import { LeadStatus } from "@prisma/client";

import { AppError } from "../../shared/error";
import { parseSpreadsheet, LeadCSVRow } from "../../utils/readCsv";
import { normalizeRow, NormalizedLeadRow } from "../../utils/leadImportHelper";
import {
  normalizeImportEmail,
  normalizeImportPhone,
  normalizeImportStatus,
} from "../../config/leadImportSchema";
import {
  resolveOrganizationCountryCode,
  normalizeEmail,
  normalizePhone,
} from "../../utils/identityNormalization";
import { CountryCode } from "libphonenumber-js";
import { extractLeadsFromUnstructuredFile } from "./aiExtraction.service";
import { createLeadSchema } from "../../validators/lead.validator";
import {
  CsvValidationResult,
  FailedImportRow,
  LeadImportData,
  ValidatedLeadRow,
} from "./types";
import { prisma } from "../../lib/prisma";

/**
 * Maximum rows allowed in a single import.
 */
const MAX_IMPORT_ROWS = 5000;

/**
 * Parse uploaded file (CSV, XLSX, XLS, PDF, PPT, images).
 */
export async function parseImportFile(
  file: Express.Multer.File
): Promise<{
  rows: LeadCSVRow[];
  normalizedRows: NormalizedLeadRow[];
}> {
  const extension = file.originalname.split(".").pop()?.toLowerCase() || "";
  const mime = (file.mimetype || "").toLowerCase();
  let rows: LeadCSVRow[] = [];

  if (["csv", "xlsx", "xls"].includes(extension)) {
    rows = await parseSpreadsheet(
      file.buffer,
      file.originalname,
      file.mimetype
    );
  } else if (
    ["pdf", "docx", "txt", "ppt", "pptx", "png", "jpg", "jpeg"].includes(
      extension
    ) ||
    mime === "application/pdf"
  ) {
    rows = await extractLeadsFromUnstructuredFile(file);
  } else {
    throw AppError.badRequest("Unsupported file type.");
  }

  if (rows.length === 0) {
    throw AppError.badRequest(
      "Spreadsheet file is empty or contains no data rows."
    );
  }

  if (rows.length > MAX_IMPORT_ROWS) {
    throw AppError.badRequest(
      `Maximum ${MAX_IMPORT_ROWS} rows are allowed per import.`
    );
  }

  return {
    rows,
    normalizedRows: rows.map(normalizeRow),
  };
}

/**
 * Shared validation context.
 */
interface ValidationContext {
  assignees: Set<string>;
  existingEmails: Set<string>;
  existingPhones: Set<string>;
  csvEmails: Set<string>;
  csvPhones: Set<string>;
  orgCountry: CountryCode;
}

/**
 * Loads only data required for validation.
 */
async function buildValidationContext(
  organizationId: string,
  rows: NormalizedLeadRow[]
): Promise<ValidationContext> {
  let orgCountry: CountryCode = "IN";
  try {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { country: true },
    });
    orgCountry = resolveOrganizationCountryCode(org?.country);
  } catch {
    // If organization lookup fails, fallback to default 'IN'
  }

  const rawEmails = rows
    .map((row) => row.email)
    .filter((value): value is string => Boolean(value));

  const normalizedEmails = rawEmails
    .map((e) => normalizeEmail(e) ?? e.toLowerCase().trim())
    .filter((value): value is string => Boolean(value));

  const rawPhones = rows
    .map((row) => row.phone)
    .filter((value): value is string => Boolean(value));

  const normalizedPhones = rawPhones
    .map((p) => normalizePhone(p, orgCountry) ?? normalizeImportPhone(p) ?? p.trim())
    .filter((value): value is string => Boolean(value));

  // Search using both variations to ensure matches across un-migrated or mixed case DB records
  const emailSearchList = Array.from(new Set([...rawEmails, ...normalizedEmails]));
  const phoneSearchList = Array.from(new Set([...rawPhones, ...normalizedPhones]));

  const orConditions: any[] = [];
  if (emailSearchList.length > 0) {
    orConditions.push({ email: { in: emailSearchList } });
    orConditions.push({ normalizedEmail: { in: emailSearchList } });
  }
  if (phoneSearchList.length > 0) {
    orConditions.push({ phone: { in: phoneSearchList } });
    orConditions.push({ normalizedPhone: { in: phoneSearchList } });
  }

  const [users, leads] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId },
      select: { id: true },
    }),
    orConditions.length > 0
      ? prisma.lead.findMany({
          where: {
            organizationId,
            OR: orConditions,
          },
          select: {
            email: true,
            phone: true,
            normalizedEmail: true,
            normalizedPhone: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const existingEmails = new Set<string>();
  const existingPhones = new Set<string>();

  for (const lead of (leads as any[])) {
    if (lead.email) {
      existingEmails.add(lead.email.toLowerCase().trim());
      const ne = normalizeEmail(lead.email);
      if (ne) existingEmails.add(ne);
    }
    if (lead.normalizedEmail) {
      existingEmails.add(lead.normalizedEmail.toLowerCase().trim());
    }
    if (lead.phone) {
      existingPhones.add(lead.phone.trim());
      const np = normalizePhone(lead.phone, orgCountry) ?? normalizeImportPhone(lead.phone);
      if (np) existingPhones.add(np);
    }
    if (lead.normalizedPhone) {
      existingPhones.add(lead.normalizedPhone.trim());
      const np = normalizePhone(lead.normalizedPhone, orgCountry);
      if (np) existingPhones.add(np);
    }
  }

  return {
    assignees: new Set(users.map((user) => user.id)),
    existingEmails,
    existingPhones,
    csvEmails: new Set<string>(),
    csvPhones: new Set<string>(),
    orgCountry,
  };
}

/**
 * Duplicate Email Validation (Case-insensitive)
 */
function validateDuplicateEmail(
  email: string | null,
  context: ValidationContext
): string | null {
  if (!email) {
    return null;
  }

  const normalizedEmail = normalizeEmail(email) ?? email.toLowerCase().trim();
  if (!normalizedEmail) {
    return null;
  }

  if (context.csvEmails.has(normalizedEmail)) {
    return "Duplicate email found in spreadsheet.";
  }

  if (context.existingEmails.has(normalizedEmail) || context.existingEmails.has(email.toLowerCase().trim())) {
    return "Email already exists.";
  }

  context.csvEmails.add(normalizedEmail);
  return null;
}

/**
 * Duplicate Phone Validation (Normalized format)
 */
function validateDuplicatePhone(
  phone: string | null,
  context: ValidationContext
): string | null {
  if (!phone) {
    return null;
  }

  const normalizedPhone =
    normalizePhone(phone, context.orgCountry) ??
    normalizeImportPhone(phone) ??
    phone.trim();

  if (!normalizedPhone) {
    return null;
  }

  if (context.csvPhones.has(normalizedPhone)) {
    return "Duplicate phone found in spreadsheet.";
  }

  if (context.existingPhones.has(normalizedPhone) || context.existingPhones.has(phone.trim())) {
    return "Phone already exists.";
  }

  context.csvPhones.add(normalizedPhone);
  return null;
}

/**
 * Assignee Validation
 */
function validateAssignee(
  assignedToId: string | null,
  context: ValidationContext
): string | null {
  if (!assignedToId) {
    return null;
  }

  if (!context.assignees.has(assignedToId)) {
    return "Assigned user does not belong to this organization.";
  }

  return null;
}

/**
 * Validate Parsed Spreadsheet Rows
 */
export async function validateRows(
  organizationId: string,
  rows: LeadCSVRow[],
  normalizedRows: NormalizedLeadRow[]
): Promise<CsvValidationResult> {
  const context = await buildValidationContext(
    organizationId,
    normalizedRows
  );

  const validRows: ValidatedLeadRow[] = [];
  const failedRows: FailedImportRow[] = [];

  for (let index = 0; index < normalizedRows.length; index++) {
    const normalizedRow = normalizedRows[index];
    const originalRow = rows[index];
    const csvRow = index + 2; // Row number in spreadsheet (header is row 1)

    // Zod validation with createLeadSchema
    const parsed = createLeadSchema.safeParse({
      ...normalizedRow,
      status: normalizeImportStatus(normalizedRow.status),
    });

    if (!parsed.success) {
      failedRows.push({
        row: csvRow,
        reason: parsed.error.errors
          .map((error) => error.message)
          .join(", "),
        data: originalRow,
      });
      continue;
    }

    // Email duplicate validation
    const emailError = validateDuplicateEmail(
      normalizedRow.email,
      context
    );
    if (emailError) {
      failedRows.push({
        row: csvRow,
        reason: emailError,
        data: originalRow,
      });
      continue;
    }

    // Phone duplicate validation
    const phoneError = validateDuplicatePhone(
      normalizedRow.phone,
      context
    );
    if (phoneError) {
      failedRows.push({
        row: csvRow,
        reason: phoneError,
        data: originalRow,
      });
      continue;
    }

    // Assignee validation
    const assigneeError = validateAssignee(
      normalizedRow.assignedToId,
      context
    );
    if (assigneeError) {
      failedRows.push({
        row: csvRow,
        reason: assigneeError,
        data: originalRow,
      });
      continue;
    }

    const normEmailVal = normalizedRow.email
      ? (normalizeEmail(normalizedRow.email) ?? normalizedRow.email.toLowerCase().trim())
      : null;
    const normPhoneVal = normalizedRow.phone
      ? (normalizePhone(normalizedRow.phone, context.orgCountry) ?? normalizeImportPhone(normalizedRow.phone) ?? normalizedRow.phone.trim())
      : null;

    // Valid lead domain entity preserving all central schema fields
    const lead: LeadImportData = {
      name: normalizedRow.name!,
      email: normalizedRow.email ? normalizedRow.email.toLowerCase().trim() : null,
      normalizedEmail: normEmailVal,
      phone: normalizedRow.phone ?? null,
      normalizedPhone: normPhoneVal,
      company: normalizedRow.company ?? null,
      industry: normalizedRow.industry ?? null,
      companySize: normalizedRow.companySize ?? null,
      jobTitle: normalizedRow.jobTitle ?? null,
      city: normalizedRow.city ?? null,
      state: normalizedRow.state ?? null,
      country: normalizedRow.country ?? null,
      language: normalizedRow.language ?? null,
      pinCode: normalizedRow.pinCode ?? null,
      territory: normalizedRow.territory ?? null,
      product: normalizedRow.product ?? null,
      budget: normalizedRow.budget ?? null,
      source: normalizedRow.source ?? null,
      status: normalizeImportStatus(normalizedRow.status),
      assignedToId: normalizedRow.assignedToId ?? null,
      externalId: normalizedRow.externalId ?? null,
      customFields: normalizedRow.customFields,
    };

    validRows.push({
      csvRow,
      lead,
      tags: normalizedRow.tags,
      note: normalizedRow.note,
    });
  }

  return {
    validRows,
    failedRows,
    totalRows: rows.length,
  };
}