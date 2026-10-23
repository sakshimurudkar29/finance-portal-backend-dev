import { Lead, LeadActivityType, LeadStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { createLeadSchema } from "../../validators/lead.validator";
import { normalizeImportPhone, normalizeImportStatus } from "../../config/leadImportSchema";
import { extractLeadsFromText, ExtractedLeadItem } from "./textLeadExtraction.service";

export interface TextLeadImportInput {
  text: string;
  organizationId: string;
  createdById: string;
}

export interface FailedTextLeadRecord {
  lead: ExtractedLeadItem;
  reason: string;
}

export interface TextLeadImportResult {
  success: boolean;
  totalExtracted: number;
  importedCount: number;
  failedCount: number;
  importedLeads: Lead[];
  failedLeads: FailedTextLeadRecord[];
  extractedLeads: ExtractedLeadItem[];
}

/**
 * Service to process and save bulk leads from unstructured copied and pasted text
 */
export async function importLeadsFromText(input: TextLeadImportInput): Promise<TextLeadImportResult> {
  const { text, organizationId, createdById } = input;

  // Step 1: Extract leads from unstructured text
  const extractedLeads = await extractLeadsFromText(text);

  if (extractedLeads.length === 0) {
    return {
      success: true,
      totalExtracted: 0,
      importedCount: 0,
      failedCount: 0,
      importedLeads: [],
      failedLeads: [],
      extractedLeads: [],
    };
  }

  // Step 2: Build validation context for duplicate detection
  const emails = extractedLeads
    .map((l) => (l.email ? l.email.toLowerCase().trim() : null))
    .filter((e): e is string => Boolean(e));

  const phones = extractedLeads
    .map((l) => (l.phone ? normalizeImportPhone(l.phone) ?? l.phone.trim() : null))
    .filter((p): p is string => Boolean(p));

  const orConditions: any[] = [];
  if (emails.length > 0) {
    orConditions.push({ email: { in: emails } });
  }
  if (phones.length > 0) {
    orConditions.push({ phone: { in: phones } });
  }

  // Check existing DB records for this organization
  const existingLeads = orConditions.length > 0
    ? await prisma.lead.findMany({
        where: {
          organizationId,
          OR: orConditions,
        },
        select: {
          email: true,
          phone: true,
        },
      })
    : [];

  const existingEmails = new Set<string>();
  const existingPhones = new Set<string>();

  for (const el of existingLeads) {
    if (el.email) {
      existingEmails.add(el.email.toLowerCase().trim());
    }
    if (el.phone) {
      existingPhones.add(normalizeImportPhone(el.phone) ?? el.phone.trim());
      existingPhones.add(el.phone.trim());
    }
  }

  // Step 3: Validate and filter leads
  const seenBatchEmails = new Set<string>();
  const seenBatchPhones = new Set<string>();

  const validItems: ExtractedLeadItem[] = [];
  const failedLeads: FailedTextLeadRecord[] = [];

  for (const lead of extractedLeads) {
    // Basic validation with createLeadSchema
    const parseResult = createLeadSchema.safeParse({
      name: lead.name,
      email: lead.email || undefined,
      phone: lead.phone || undefined,
      company: lead.company || undefined,
      jobTitle: lead.jobTitle || undefined,
      city: lead.city || undefined,
      state: lead.state || undefined,
      country: lead.country || undefined,
      budget: lead.budget ?? undefined,
      source: lead.source || undefined,
      status: lead.status || LeadStatus.NEW,
      tags: lead.tags || [],
      note: lead.note || undefined,
    });

    if (!parseResult.success) {
      failedLeads.push({
        lead,
        reason: parseResult.error.errors.map((e) => e.message).join(", "),
      });
      continue;
    }

    // Check email duplicates
    if (lead.email) {
      const normEmail = lead.email.toLowerCase().trim();
      if (seenBatchEmails.has(normEmail)) {
        failedLeads.push({
          lead,
          reason: `Duplicate email '${lead.email}' in pasted text batch.`,
        });
        continue;
      }
      if (existingEmails.has(normEmail)) {
        failedLeads.push({
          lead,
          reason: `Lead with email '${lead.email}' already exists in your organization.`,
        });
        continue;
      }
      seenBatchEmails.add(normEmail);
    }

    // Check phone duplicates
    if (lead.phone) {
      const normPhone = normalizeImportPhone(lead.phone) ?? lead.phone.trim();
      if (seenBatchPhones.has(normPhone)) {
        failedLeads.push({
          lead,
          reason: `Duplicate phone '${lead.phone}' in pasted text batch.`,
        });
        continue;
      }
      if (existingPhones.has(normPhone) || existingPhones.has(lead.phone.trim())) {
        failedLeads.push({
          lead,
          reason: `Lead with phone '${lead.phone}' already exists in your organization.`,
        });
        continue;
      }
      seenBatchPhones.add(normPhone);
    }

    validItems.push(lead);
  }

  // Step 4: Persist valid leads into database
  const importedLeads: Lead[] = [];

  for (const item of validItems) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const lead = await tx.lead.create({
          data: {
            organizationId,
            name: item.name,
            email: item.email ? item.email.toLowerCase().trim() : null,
            phone: item.phone ?? null,
            company: item.company ?? null,
            jobTitle: item.jobTitle ?? null,
            city: item.city ?? null,
            state: item.state ?? null,
            country: item.country ?? null,
            budget: item.budget ?? null,
            source: item.source ?? "Text Import",
            status: item.status ?? LeadStatus.NEW,
          },
        });

        // Tags
        if (item.tags && item.tags.length > 0) {
          await tx.leadTag.createMany({
            data: item.tags.map((label) => ({
              leadId: lead.id,
              label,
            })),
            skipDuplicates: true,
          });
        }

        // Status history
        await tx.leadStatusHistory.create({
          data: {
            leadId: lead.id,
            fromStatus: null,
            toStatus: lead.status,
          },
        });

        // Note
        if (item.note) {
          await tx.leadNote.create({
            data: {
              leadId: lead.id,
              createdById,
              note: item.note,
            },
          });
        }

        // Activity log
        await tx.leadActivity.create({
          data: {
            leadId: lead.id,
            type: LeadActivityType.CREATED,
            message: "Lead imported from copied and pasted text",
            createdById,
          },
        });

        return tx.lead.findUnique({
          where: { id: lead.id },
          include: {
            tags: true,
            assignedTo: { select: { id: true, name: true, email: true } },
          },
        });
      });

      if (created) {
        importedLeads.push(created as Lead);
      }
    } catch (saveError: any) {
      console.error("[TextLeadImport] Failed to save lead:", item.name, saveError);
      failedLeads.push({
        lead: item,
        reason: saveError?.message || "Failed to save lead to database.",
      });
    }
  }

  return {
    success: true,
    totalExtracted: extractedLeads.length,
    importedCount: importedLeads.length,
    failedCount: failedLeads.length,
    importedLeads,
    failedLeads,
    extractedLeads,
  };
}
