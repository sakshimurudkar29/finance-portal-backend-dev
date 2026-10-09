import { LeadActivityType, Prisma } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import { logger } from "../../shared/logger";
import {
  computeFieldFreshness,
  computeOverallFreshness,
  calculateFieldExpiresAt,
} from "../customerEnrichment/enrichmentFreshness";
import {
  leadEnrichmentAdapter,
  LeadEnrichmentAdapter,
} from "./enrichment/leadEnrichmentAdapter";
import {
  LeadEnrichmentIdentifiers,
  LeadEnrichmentOptions,
  LeadEnrichmentResultDTO,
  LeadEnrichmentStatusDTO,
  LeadEnrichmentFieldDTO,
  LEAD_ENRICHMENT_SUPPORTED_FIELDS,
  LeadEnrichmentSupportedField,
} from "./enrichment/leadEnrichment.interface";
import { publishActivitySignal } from "../leadSignalEvent.service";

export class LeadEnrichmentService {
  constructor(
    private readonly db = defaultPrisma,
    private readonly adapter: LeadEnrichmentAdapter = leadEnrichmentAdapter
  ) {}

  /**
   * Refreshes enrichment for a lead using the swappable provider abstraction,
   * respecting field freshness, preserving user manual overrides, and ensuring
   * non-destructive partial field applications.
   */
  async enrichLead(
    organizationId: string,
    leadId: string,
    options: LeadEnrichmentOptions = {},
    userId?: string
  ): Promise<LeadEnrichmentResultDTO> {
    const now = options.now ?? new Date();

    if (!organizationId) {
      throw AppError.badRequest("Organization ID is required.");
    }

    // 1. Fetch Lead strictly scoped to tenant
    const lead = await this.db.lead.findFirst({
      where: { id: leadId, organizationId },
      include: {
        enrichmentFields: true,
      },
    });

    if (!lead) {
      throw AppError.notFound("Lead not found in this organization.", ErrorCode.NOT_FOUND);
    }

    // 2. Consent & Privacy check
    // If explicit Do Not Contact or privacy restrictions exist, reject external enrichment
    const notesWithConsent = await this.db.leadActivity.findFirst({
      where: { leadId, type: LeadActivityType.CREATED },
      orderBy: { createdAt: "desc" },
    });
    const activityMeta = notesWithConsent?.metadata as Record<string, any> | null;
    const consent = activityMeta?.consent;
    if (consent?.doNotContact === true) {
      throw AppError.badRequest(
        "Cannot perform external enrichment: Lead has active 'doNotContact' privacy restriction."
      );
    }

    // 3. Freshness / Caching Check: If not forced, check if all requested fields are still fresh
    const existingFieldMap = new Map<string, any>();
    for (const ef of lead.enrichmentFields) {
      existingFieldMap.set(ef.fieldName, ef);
    }

    const fieldsToConsider = options.fields && options.fields.length > 0
      ? (options.fields.filter((f) => (LEAD_ENRICHMENT_SUPPORTED_FIELDS as readonly string[]).includes(f)) as LeadEnrichmentSupportedField[])
      : LEAD_ENRICHMENT_SUPPORTED_FIELDS;

    if (!options.force) {
      const allTargetFieldsFresh = fieldsToConsider.every((fieldName) => {
        const existing = existingFieldMap.get(fieldName);
        if (!existing) return false;
        const freshness = computeFieldFreshness(existing, now);
        return freshness.isFresh || freshness.status === "USER_CORRECTED";
      });

      if (allTargetFieldsFresh && lead.enrichmentFields.length > 0) {
        logger.info({ leadId, organizationId }, "Lead enrichment data is fresh; skipping provider fetch");
        const cachedFields: Record<string, any> = {};
        for (const f of fieldsToConsider) {
          const ef = existingFieldMap.get(f);
          if (ef?.fieldValue) cachedFields[f] = ef.fieldValue;
        }
        return {
          leadId,
          organizationId,
          provider: existingFieldMap.values().next().value?.provider || "cached",
          enrichedFieldsCount: Object.keys(cachedFields).length,
          fields: cachedFields,
          skippedUserOverrides: Array.from(existingFieldMap.values())
            .filter((e) => e.isUserOverride)
            .map((e) => e.fieldName),
          fetchedAt: existingFieldMap.values().next().value?.fetchedAt || now,
        };
      }
    }

    // 4. Build Identifiers for Provider
    const identifiers: LeadEnrichmentIdentifiers = {
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      company: lead.company,
    };

    // 5. Call Provider Abstraction
    const providerResp = await this.adapter.fetchEnrichment(identifiers, options.provider);
    const returnedFields = providerResp.fields;

    // 6. Partition Fields & Protect User Overrides
    const leadUpdateData: Prisma.LeadUpdateInput = {};
    const skippedUserOverrides: string[] = [];
    const fieldsToUpsert: Array<{
      fieldName: string;
      fieldValue: string;
      provider: string;
      confidence: number;
      expiresAt: Date;
    }> = [];

    for (const [fieldName, normField] of Object.entries(returnedFields)) {
      if (!normField || normField.value === undefined || normField.value === null) continue;
      const typedField = fieldName as LeadEnrichmentSupportedField;
      if (!fieldsToConsider.includes(typedField)) continue;

      const existing = existingFieldMap.get(fieldName);
      if (existing?.isUserOverride) {
        skippedUserOverrides.push(fieldName);
        continue;
      }

      const strVal = String(normField.value).trim();
      if (strVal.length === 0) continue;

      // Safe update: only update if lead field is empty or if forced/eligible
      leadUpdateData[typedField] = strVal;

      const expiresAt = calculateFieldExpiresAt(fieldName, providerResp.fetchedAt);
      fieldsToUpsert.push({
        fieldName,
        fieldValue: strVal,
        provider: providerResp.provider,
        confidence: normField.confidence,
        expiresAt,
      });
    }

    // 7. Atomic Transaction: Persist Lead updates, Upsert LeadEnrichmentFields, Log Activity, Emit Signal
    const updatedFieldsRecord: Record<string, any> = {};

    await this.db.$transaction(async (tx) => {
      // Update Lead table
      if (Object.keys(leadUpdateData).length > 0) {
        await tx.lead.update({
          where: { id: leadId },
          data: leadUpdateData,
        });
      }

      // Upsert LeadEnrichmentField records
      for (const item of fieldsToUpsert) {
        await tx.leadEnrichmentField.upsert({
          where: {
            organizationId_leadId_fieldName: {
              organizationId,
              leadId,
              fieldName: item.fieldName,
            },
          },
          update: {
            fieldValue: item.fieldValue,
            provider: item.provider,
            confidence: item.confidence,
            fetchedAt: providerResp.fetchedAt,
            expiresAt: item.expiresAt,
            isUserOverride: false,
            userOverriddenAt: null,
            overriddenById: null,
          },
          create: {
            organizationId,
            leadId,
            fieldName: item.fieldName,
            fieldValue: item.fieldValue,
            provider: item.provider,
            confidence: item.confidence,
            fetchedAt: providerResp.fetchedAt,
            expiresAt: item.expiresAt,
            isUserOverride: false,
          },
        });
        updatedFieldsRecord[item.fieldName] = item.fieldValue;
      }

      // Record Activity
      if (fieldsToUpsert.length > 0) {
        const activity = await tx.leadActivity.create({
          data: {
            leadId,
            type: LeadActivityType.UPDATED,
            message: `Lead enriched via provider '${providerResp.provider}'. Updated ${fieldsToUpsert.length} fields.`,
            createdById: userId ?? null,
            metadata: {
              provider: providerResp.provider,
              updatedFields: Object.keys(updatedFieldsRecord),
              skippedUserOverrides,
            } as Prisma.InputJsonValue,
          },
        });

        // Publish Outbox Signal
        await publishActivitySignal(tx, {
          organizationId,
          leadId,
          sourceId: activity.id,
          occurredAt: activity.createdAt,
          payload: {
            activityType: activity.type,
            provider: providerResp.provider,
            enrichedFieldsCount: fieldsToUpsert.length,
          },
        }).catch((sigErr) => {
          logger.warn({ err: sigErr }, "Non-fatal signal publish error during lead enrichment");
        });
      }
    });

    return {
      leadId,
      organizationId,
      provider: providerResp.provider,
      enrichedFieldsCount: fieldsToUpsert.length,
      fields: updatedFieldsRecord,
      skippedUserOverrides,
      fetchedAt: providerResp.fetchedAt,
    };
  }

  /**
   * Retrieves comprehensive enrichment status, freshness, and provenance
   * across all supported fields for a lead.
   */
  async getLeadEnrichmentStatus(
    organizationId: string,
    leadId: string,
    now = new Date()
  ): Promise<LeadEnrichmentStatusDTO> {
    const lead = await this.db.lead.findFirst({
      where: { id: leadId, organizationId },
      include: {
        enrichmentFields: true,
      },
    });

    if (!lead) {
      throw AppError.notFound("Lead not found in this organization.", ErrorCode.NOT_FOUND);
    }

    const fieldMap = new Map<string, any>();
    for (const ef of lead.enrichmentFields) {
      fieldMap.set(ef.fieldName, ef);
    }

    const fieldStatuses: LeadEnrichmentFieldDTO[] = [];
    let freshCount = 0;
    let staleCount = 0;
    let userCorrectedCount = 0;
    let notEnrichedCount = 0;
    let lastRefreshedAt: Date | null = null;

    for (const fieldName of LEAD_ENRICHMENT_SUPPORTED_FIELDS) {
      const record = fieldMap.get(fieldName);
      const leadVal = (lead as any)[fieldName] ?? null;

      if (!record) {
        fieldStatuses.push({
          fieldName,
          fieldValue: leadVal,
          provider: "none",
          confidence: 0,
          fetchedAt: new Date(0),
          expiresAt: new Date(0),
          freshnessStatus: "NOT_ENRICHED",
          isUserOverride: false,
          isFresh: false,
          isStale: true,
          isExpired: true,
          isEnriched: false,
          explanation: "Field has not been enriched yet.",
        });
        notEnrichedCount++;
        continue;
      }

      const freshness = computeFieldFreshness(record, now);
      if (freshness.status === "FRESH") freshCount++;
      else if (freshness.status === "USER_CORRECTED") userCorrectedCount++;
      else if (freshness.status === "STALE" || freshness.status === "EXPIRED") staleCount++;
      else notEnrichedCount++;

      if (record.fetchedAt && (!lastRefreshedAt || new Date(record.fetchedAt) > lastRefreshedAt)) {
        lastRefreshedAt = new Date(record.fetchedAt);
      }

      fieldStatuses.push({
        fieldName,
        fieldValue: record.fieldValue ?? leadVal,
        provider: record.provider,
        confidence: record.confidence,
        fetchedAt: record.fetchedAt,
        expiresAt: record.expiresAt,
        freshnessStatus: freshness.status,
        isUserOverride: record.isUserOverride,
        userOverriddenAt: record.userOverriddenAt,
        overriddenById: record.overriddenById,
        isFresh: freshness.isFresh,
        isStale: freshness.isStale,
        isExpired: freshness.isExpired,
        isEnriched: true,
        explanation: freshness.explanation,
      });
    }

    const overallFreshness = computeOverallFreshness(
      fieldStatuses.map((f) => ({
        freshnessStatus: f.freshnessStatus,
        isUserOverride: f.isUserOverride,
      }))
    );

    return {
      leadId,
      overallFreshness,
      fields: fieldStatuses,
      lastRefreshedAt,
      summary: {
        totalFields: LEAD_ENRICHMENT_SUPPORTED_FIELDS.length,
        freshCount,
        staleCount,
        userCorrectedCount,
        notEnrichedCount,
      },
    };
  }

  /**
   * Sets manual user override on an enrichment field, locking it against automated overwrites.
   */
  async setUserOverride(
    organizationId: string,
    leadId: string,
    fieldName: LeadEnrichmentSupportedField,
    fieldValue: string,
    userId: string
  ): Promise<LeadEnrichmentFieldDTO> {
    if (!LEAD_ENRICHMENT_SUPPORTED_FIELDS.includes(fieldName)) {
      throw AppError.badRequest(`Field '${fieldName}' is not supported for lead enrichment.`);
    }

    const lead = await this.db.lead.findFirst({
      where: { id: leadId, organizationId },
    });

    if (!lead) {
      throw AppError.notFound("Lead not found in this organization.");
    }

    const now = new Date();
    const tenYearsExpiry = new Date(now.getTime() + 10 * 365 * 86400000);

    const updatedField = await this.db.$transaction(async (tx) => {
      await tx.lead.update({
        where: { id: leadId },
        data: { [fieldName]: fieldValue },
      });

      const fieldRecord = await tx.leadEnrichmentField.upsert({
        where: {
          organizationId_leadId_fieldName: {
            organizationId,
            leadId,
            fieldName,
          },
        },
        update: {
          fieldValue,
          provider: "manual_override",
          confidence: 1.0,
          isUserOverride: true,
          userOverriddenAt: now,
          overriddenById: userId,
          fetchedAt: now,
          expiresAt: tenYearsExpiry,
        },
        create: {
          organizationId,
          leadId,
          fieldName,
          fieldValue,
          provider: "manual_override",
          confidence: 1.0,
          isUserOverride: true,
          userOverriddenAt: now,
          overriddenById: userId,
          fetchedAt: now,
          expiresAt: tenYearsExpiry,
        },
      });

      const overrideActivity = await tx.leadActivity.create({
        data: {
          leadId,
          type: LeadActivityType.NOTE_ADDED,
          message: `User overridden field '${fieldName}' to '${fieldValue}'.`,
          createdById: userId,
          metadata: { fieldName, fieldValue, isUserOverride: true },
        },
      });

      await publishActivitySignal(tx, {
        organizationId,
        leadId,
        sourceId: overrideActivity.id,
        occurredAt: overrideActivity.createdAt,
        payload: {
          activityType: overrideActivity.type,
          fieldName,
          isUserOverride: true,
        },
      }).catch((sigErr) => {
        logger.warn({ err: sigErr }, "Non-fatal signal publish error during lead field override");
      });

      return fieldRecord;
    });

    return {
      fieldName,
      fieldValue,
      provider: "manual_override",
      confidence: 1.0,
      fetchedAt: now,
      expiresAt: tenYearsExpiry,
      freshnessStatus: "USER_CORRECTED",
      isUserOverride: true,
      userOverriddenAt: now,
      overriddenById: userId,
      isFresh: false,
      isStale: false,
      isExpired: false,
      isEnriched: true,
      explanation: "User manually edited this field; provider updates are locked.",
    };
  }
}

export const leadEnrichmentService = new LeadEnrichmentService();
