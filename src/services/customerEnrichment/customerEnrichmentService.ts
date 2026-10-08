import { CustomerCanonicalType } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import {
  CustomerEnrichmentFieldStatus,
  CustomerEnrichmentStatusResult,
  EnrichmentRefreshOptions,
  EnrichmentRefreshResult,
  EnrichmentTargetType,
} from "../../types/customerEnrichment";
import { enrichmentProviderRegistry } from "./enrichmentProvider.interface";
import {
  calculateFieldExpiresAt,
  computeFieldFreshness,
  computeOverallFreshness,
} from "./enrichmentFreshness";
import { normalizeEmail, normalizePhone } from "../../utils/identityNormalization";

export class CustomerEnrichmentService {
  constructor(private readonly db = prisma) {}

  /**
   * Refreshes customer enrichment by invoking the configured provider,
   * safely applying eligible fields, and strictly preserving user-corrected values.
   */
  async refreshCustomerEnrichment(
    organizationId: string,
    customerId: string,
    options: EnrichmentRefreshOptions = {}
  ): Promise<EnrichmentRefreshResult> {
    const now = options.now ?? new Date();

    // 1. Resolve customer strictly scoped to organization
    const customer = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
      include: {
        company: true,
        contact: true,
        enrichmentFields: true,
      },
    });

    if (!customer) {
      throw AppError.notFound(
        "Customer not found in this organization.",
        ErrorCode.CUSTOMER_NOT_FOUND
      );
    }

    // 2. Resolve enrichment provider
    const provider = enrichmentProviderRegistry.getProvider(options.provider);

    // 3. Determine enrichment target and identifiers
    const isCompany =
      Boolean(customer.company) ||
      customer.canonicalType === CustomerCanonicalType.ORGANIZATION ||
      (customer.canonicalType as any) === "COMPANY";
    const targetType: EnrichmentTargetType = isCompany ? "COMPANY" : "CONTACT";

    const email = customer.company?.email || customer.email || null;
    const domain = customer.company?.website
      ? this.extractDomain(customer.company.website)
      : email
      ? this.extractDomain(email)
      : null;

    // 4. Call the provider through the provider abstraction
    const response =
      targetType === "COMPANY"
        ? await provider.enrichCompany({
            domain,
            name: customer.company?.name || customer.name,
            email,
            phone: customer.company?.phone || customer.phone || null,
            externalId: customer.externalId || null,
          })
        : await provider.enrichContact({
            email,
            phone: customer.contact?.phone || customer.phone || null,
            name: customer.contact?.name || customer.name,
            companyDomain: domain,
            externalId: customer.externalId || null,
          });

    if (!response || !response.success || !response.fields) {
      throw new AppError(
        ErrorCode.ENRICHMENT_PROVIDER_ERROR,
        "Enrichment provider returned an unsuccessful response.",
        502
      );
    }

    // 5. Existing field map for lookup
    const existingFieldMap = new Map<string, any>();
    for (const ef of customer.enrichmentFields || []) {
      existingFieldMap.set(ef.fieldName, ef);
    }

    const updatedFields: string[] = [];
    const skippedUserOverrides: string[] = [];
    const skippedFreshFields: string[] = [];
    const fieldResults: Record<
      string,
      {
        status: "APPLIED" | "SKIPPED_USER_OVERRIDE" | "SKIPPED_FRESH" | "UNAVAILABLE";
        value: any;
        providerValue?: any;
        confidence?: number;
        expiresAt?: Date;
        isUserOverride?: boolean;
      }
    > = {};

    const customerUpdates: Record<string, any> = {};
    const companyUpdates: Record<string, any> = {};
    const contactUpdates: Record<string, any> = {};
    const fieldsToUpsert: Array<{
      fieldName: string;
      fieldValue: string;
      provider: string;
      confidence: number;
      fetchedAt: Date;
      expiresAt: Date;
    }> = [];

    // Filter requested fields if specified
    const targetFields = options.fields && options.fields.length > 0
      ? Object.keys(response.fields).filter((f) => options.fields!.includes(f))
      : Object.keys(response.fields);

    for (const fieldName of targetFields) {
      const payload = response.fields[fieldName];
      const val =
        typeof payload === "object" && payload !== null && "value" in payload
          ? payload.value
          : payload;

      if (val === undefined || val === null || val === "") {
        continue;
      }

      const existing = existingFieldMap.get(fieldName);

      // Requirement 8: User correction protection
      if (existing?.isUserOverride) {
        skippedUserOverrides.push(fieldName);
        fieldResults[fieldName] = {
          status: "SKIPPED_USER_OVERRIDE",
          value: existing.fieldValue,
          providerValue: val,
          isUserOverride: true,
        };
        continue;
      }

      // Requirement 13: Avoid unnecessary refreshes if field is still fresh (unless force = true)
      if (!options.force && existing) {
        const freshness = computeFieldFreshness(existing, now);
        if (freshness.isFresh) {
          skippedFreshFields.push(fieldName);
          fieldResults[fieldName] = {
            status: "SKIPPED_FRESH",
            value: existing.fieldValue,
            providerValue: val,
          };
          continue;
        }
      }

      // Validate & clamp confidence (default 0.85 if missing)
      const rawConf =
        typeof payload === "object" && payload !== null && "confidence" in payload
          ? payload.confidence
          : undefined;
      const confidence =
        typeof rawConf === "number" && !isNaN(rawConf)
          ? Math.max(0.0, Math.min(1.0, rawConf))
          : 0.85;

      const expiresAt = calculateFieldExpiresAt(fieldName, response.fetchedAt);

      fieldsToUpsert.push({
        fieldName,
        fieldValue: String(val),
        provider: response.provider,
        confidence,
        fetchedAt: response.fetchedAt,
        expiresAt,
      });

      // Apply field to corresponding customer / company / contact record
      this.routeFieldUpdate(
        fieldName,
        val,
        customer,
        customerUpdates,
        companyUpdates,
        contactUpdates
      );

      updatedFields.push(fieldName);
      fieldResults[fieldName] = {
        status: "APPLIED",
        value: val,
        providerValue: val,
        confidence,
        expiresAt,
      };
    }

    // 6. Persist updates in database transaction
    await this.db.$transaction(async (tx) => {
      // Upsert enrichment field metadata
      for (const f of fieldsToUpsert) {
        await tx.customerEnrichmentField.upsert({
          where: {
            organizationId_customerId_fieldName: {
              organizationId,
              customerId,
              fieldName: f.fieldName,
            },
          },
          create: {
            organizationId,
            customerId,
            fieldName: f.fieldName,
            fieldValue: f.fieldValue,
            provider: f.provider,
            confidence: f.confidence,
            isUserOverride: false,
            fetchedAt: f.fetchedAt,
            expiresAt: f.expiresAt,
          },
          update: {
            fieldValue: f.fieldValue,
            provider: f.provider,
            confidence: f.confidence,
            isUserOverride: false,
            fetchedAt: f.fetchedAt,
            expiresAt: f.expiresAt,
          },
        });
      }

      // Update Customer table if any customer-level fields changed
      if (Object.keys(customerUpdates).length > 0) {
        await tx.customer.update({
          where: { id: customerId },
          data: customerUpdates,
        });
      }

      // Update Company table if linked and company fields changed
      if (customer.companyId && Object.keys(companyUpdates).length > 0) {
        await tx.company.update({
          where: { id: customer.companyId },
          data: companyUpdates,
        });
      }

      // Update Contact table if linked and contact fields changed
      if (customer.contactId && Object.keys(contactUpdates).length > 0) {
        await tx.contact.update({
          where: { id: customer.contactId },
          data: contactUpdates,
        });
      }
    });

    return {
      customerId,
      provider: response.provider,
      enrichedFieldsCount: updatedFields.length,
      updatedFields,
      skippedUserOverrides,
      skippedFreshFields,
      fields: fieldResults,
      fieldResults,
      refreshedAt: now,
    };
  }

  /**
   * Retrieves field-level enrichment status, freshness indicators, and explanations.
   */
  async getCustomerEnrichmentStatus(
    organizationId: string,
    customerId: string,
    now = new Date()
  ): Promise<CustomerEnrichmentStatusResult> {
    const customer = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
      include: {
        company: true,
        contact: true,
        enrichmentFields: true,
      },
    });

    if (!customer) {
      throw AppError.notFound(
        "Customer not found in this organization.",
        ErrorCode.CUSTOMER_NOT_FOUND
      );
    }

    const fieldMap = new Map<string, any>();
    for (const f of customer.enrichmentFields || []) {
      fieldMap.set(f.fieldName, f);
    }

    const isCompany =
      Boolean(customer.company) ||
      customer.canonicalType === CustomerCanonicalType.ORGANIZATION ||
      (customer.canonicalType as any) === "COMPANY";

    // Trackable canonical enrichment fields
    const trackableFields = isCompany
      ? [
          "companyName",
          "legalName",
          "industry",
          "companySize",
          "description",
          "website",
          "phone",
          "email",
          "addressLine1",
          "city",
          "state",
          "country",
          "pincode",
        ]
      : ["name", "email", "phone", "position", "city"];

    const fieldStatuses: CustomerEnrichmentFieldStatus[] = [];
    let freshCount = 0;
    let staleCount = 0;
    let userCorrectedCount = 0;
    let notEnrichedCount = 0;
    let latestRefreshedAt: Date | null = null;

    for (const fieldName of trackableFields) {
      const record = fieldMap.get(fieldName);
      const currentValue = this.getCurrentFieldValue(fieldName, customer);

      if (!record) {
        notEnrichedCount++;
        fieldStatuses.push({
          fieldName,
          currentValue,
          provider: null,
          confidence: null,
          fetchedAt: null,
          expiresAt: null,
          freshnessStatus: "NOT_ENRICHED",
          isUserOverride: false,
          userOverriddenAt: null,
          overriddenById: null,
          isFresh: false,
          isStale: true,
          isExpired: true,
          isEnriched: false,
          explanation: "Field has not been enriched yet.",
        });
        continue;
      }

      const freshness = computeFieldFreshness(record, now);
      if (record.fetchedAt && (!latestRefreshedAt || record.fetchedAt > latestRefreshedAt)) {
        latestRefreshedAt = record.fetchedAt;
      }

      if (freshness.status === "FRESH") freshCount++;
      else if (freshness.status === "STALE" || freshness.status === "EXPIRED") staleCount++;
      else if (freshness.status === "USER_CORRECTED") userCorrectedCount++;
      else notEnrichedCount++;

      fieldStatuses.push({
        fieldName,
        currentValue,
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

    // Also include any custom or non-canonical enriched fields present in DB
    for (const [fieldName, record] of fieldMap.entries()) {
      if (trackableFields.includes(fieldName)) continue;
      const currentValue = this.getCurrentFieldValue(fieldName, customer);
      const freshness = computeFieldFreshness(record, now);
      if (record.fetchedAt && (!latestRefreshedAt || record.fetchedAt > latestRefreshedAt)) {
        latestRefreshedAt = record.fetchedAt;
      }

      if (freshness.status === "FRESH") freshCount++;
      else if (freshness.status === "STALE" || freshness.status === "EXPIRED") staleCount++;
      else if (freshness.status === "USER_CORRECTED") userCorrectedCount++;
      else notEnrichedCount++;

      fieldStatuses.push({
        fieldName,
        currentValue,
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
      fieldStatuses.map((f) => f.freshnessStatus)
    );

    return {
      customerId,
      overallFreshness,
      fields: fieldStatuses,
      lastRefreshedAt: latestRefreshedAt,
      summary: {
        totalFields: fieldStatuses.length,
        totalEnrichedFields: freshCount + staleCount + userCorrectedCount,
        freshFields: freshCount,
        staleFields: staleCount,
        userOverriddenFields: userCorrectedCount,
        notEnrichedFields: notEnrichedCount,
        freshCount,
        staleCount,
        userCorrectedCount,
        notEnrichedCount,
      },
    };
  }

  /**
   * Marks specified fields as user-corrected/overridden when a manual edit occurs.
   * Ensures future enrichment refreshes do not overwrite manual edits.
   */
  async markUserOverrides(
    organizationId: string,
    customerId: string,
    updatedFields: Record<string, any>,
    userId?: string,
    tx?: any
  ): Promise<void> {
    const client = tx || this.db;
    if (!client || !(client as any).customerEnrichmentField) {
      return;
    }
    const now = new Date();
    const tenYearsExpiry = new Date(now.getTime() + 10 * 365 * 86400000);

    const ignoredKeys = new Set([
      "id",
      "organizationId",
      "companyId",
      "contactId",
      "leadId",
      "ownerId",
      "identityConfidence",
      "isMerged",
      "mergedIntoId",
      "createdAt",
      "updatedAt",
    ]);

    const relevantFieldKeys = Object.keys(updatedFields).filter(
      (k) => updatedFields[k] !== undefined && !ignoredKeys.has(k)
    );

    for (const fieldName of relevantFieldKeys) {
      const val = updatedFields[fieldName];
      const valStr = val === null ? "" : String(val);

      await client.customerEnrichmentField.upsert({
        where: {
          organizationId_customerId_fieldName: {
            organizationId,
            customerId,
            fieldName,
          },
        },
        create: {
          organizationId,
          customerId,
          fieldName,
          fieldValue: valStr,
          provider: "manual",
          confidence: 1.0,
          isUserOverride: true,
          userOverriddenAt: now,
          overriddenById: userId || null,
          fetchedAt: now,
          expiresAt: tenYearsExpiry,
        },
        update: {
          fieldValue: valStr,
          provider: "manual",
          confidence: 1.0,
          isUserOverride: true,
          userOverriddenAt: now,
          overriddenById: userId || null,
          expiresAt: tenYearsExpiry,
        },
      });
    }
  }

  /**
   * Reconciles enrichment field records during a customer merge:
   * - Preserves survivor manual overrides
   * - Adopts loser manual overrides if survivor has none
   * - Adopts freshest enrichment record for non-overridden fields
   * - Repoints unique loser records to survivor without orphans or key conflicts
   */
  async repointEnrichmentOnMerge(
    tx: any,
    organizationId: string,
    survivorId: string,
    loserIds: string[]
  ): Promise<void> {
    if (!tx.customerEnrichmentField?.findMany) {
      return;
    }

    const [survivorFields, loserFields] = await Promise.all([
      tx.customerEnrichmentField.findMany({
        where: { customerId: survivorId, organizationId },
      }),
      tx.customerEnrichmentField.findMany({
        where: { customerId: { in: loserIds }, organizationId },
      }),
    ]);

    const survivorFieldMap = new Map<string, any>();
    for (const sf of survivorFields) {
      survivorFieldMap.set(sf.fieldName, sf);
    }

    for (const lf of loserFields) {
      const survivorField = survivorFieldMap.get(lf.fieldName);

      if (survivorField) {
        // Both survivor and loser have this field
        if (survivorField.isUserOverride) {
          // Survivor has user override: keep survivor's, delete loser's
          await tx.customerEnrichmentField.delete({ where: { id: lf.id } });
        } else if (lf.isUserOverride) {
          // Loser has user override, survivor doesn't: update survivor, delete loser
          await tx.customerEnrichmentField.update({
            where: { id: survivorField.id },
            data: {
              fieldValue: lf.fieldValue,
              provider: lf.provider,
              confidence: lf.confidence,
              isUserOverride: true,
              userOverriddenAt: lf.userOverriddenAt,
              overriddenById: lf.overriddenById,
              fetchedAt: lf.fetchedAt,
              expiresAt: lf.expiresAt,
            },
          });
          await tx.customerEnrichmentField.delete({ where: { id: lf.id } });
        } else if (lf.fetchedAt > survivorField.fetchedAt) {
          // Loser is fresher than survivor: update survivor, delete loser
          await tx.customerEnrichmentField.update({
            where: { id: survivorField.id },
            data: {
              fieldValue: lf.fieldValue,
              provider: lf.provider,
              confidence: lf.confidence,
              fetchedAt: lf.fetchedAt,
              expiresAt: lf.expiresAt,
            },
          });
          await tx.customerEnrichmentField.delete({ where: { id: lf.id } });
        } else {
          // Survivor is fresher or equal: simply delete loser's duplicate
          await tx.customerEnrichmentField.delete({ where: { id: lf.id } });
        }
      } else {
        // Survivor does not have this field: repoint loser's row to survivor
        await tx.customerEnrichmentField.update({
          where: { id: lf.id },
          data: { customerId: survivorId },
        });
        survivorFieldMap.set(lf.fieldName, lf);
      }
    }
  }

  // ==========================================
  // Private Helper Methods
  // ==========================================

  private extractDomain(urlOrEmail: string): string | null {
    if (!urlOrEmail) return null;
    const clean = urlOrEmail.trim().toLowerCase();
    if (clean.includes("@")) {
      const parts = clean.split("@");
      return parts[1] || null;
    }
    try {
      const withProto = clean.startsWith("http") ? clean : `https://${clean}`;
      const parsed = new URL(withProto);
      return parsed.hostname.replace(/^www\./, "");
    } catch {
      return clean.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || null;
    }
  }

  private routeFieldUpdate(
    fieldName: string,
    value: any,
    customer: any,
    customerUpdates: Record<string, any>,
    companyUpdates: Record<string, any>,
    contactUpdates: Record<string, any>
  ): void {
    switch (fieldName) {
      case "companyName":
      case "name":
        if (
          customer.canonicalType === CustomerCanonicalType.ORGANIZATION ||
          (customer.canonicalType as any) === "COMPANY" ||
          !customer.name
        ) {
          customerUpdates.name = String(value);
        }
        if (customer.companyId) {
          companyUpdates.name = String(value);
        }
        if (customer.contactId && fieldName === "name") {
          contactUpdates.name = String(value);
        }
        break;
      case "legalName":
        if (customer.companyId) companyUpdates.legalName = String(value);
        break;
      case "industry":
        if (customer.companyId) companyUpdates.industry = String(value);
        break;
      case "companySize":
        if (customer.companyId) companyUpdates.companySize = String(value);
        break;
      case "description":
        if (customer.companyId) companyUpdates.description = String(value);
        break;
      case "website":
        if (customer.companyId) companyUpdates.website = String(value);
        break;
      case "phone":
        if (!customer.phone) {
          customerUpdates.phone = String(value);
          customerUpdates.normalizedPhone = normalizePhone(String(value));
        }
        if (customer.companyId && !customer.company?.phone) {
          companyUpdates.phone = String(value);
        }
        if (customer.contactId && !customer.contact?.phone) {
          contactUpdates.phone = String(value);
        }
        break;
      case "email":
        if (!customer.email) {
          customerUpdates.email = String(value);
          customerUpdates.normalizedEmail = normalizeEmail(String(value));
        }
        if (customer.companyId && !customer.company?.email) {
          companyUpdates.email = String(value);
        }
        if (customer.contactId && !customer.contact?.email) {
          contactUpdates.email = String(value);
        }
        break;
      case "addressLine1":
        if (customer.companyId) companyUpdates.addressLine1 = String(value);
        break;
      case "addressLine2":
        if (customer.companyId) companyUpdates.addressLine2 = String(value);
        break;
      case "city":
        if (customer.companyId) companyUpdates.city = String(value);
        if (customer.contactId) contactUpdates.city = String(value);
        break;
      case "state":
        if (customer.companyId) companyUpdates.state = String(value);
        break;
      case "country":
        if (customer.companyId) companyUpdates.country = String(value);
        break;
      case "pincode":
        if (customer.companyId) companyUpdates.pincode = String(value);
        break;
      case "position":
        if (customer.contactId) contactUpdates.position = String(value);
        break;
    }
  }

  private getCurrentFieldValue(fieldName: string, customer: any): any {
    switch (fieldName) {
      case "companyName":
        return (
          customer.company?.name ||
          (customer.canonicalType === CustomerCanonicalType.ORGANIZATION ||
          (customer.canonicalType as any) === "COMPANY"
            ? customer.name
            : null)
        );
      case "name":
        return customer.name;
      case "legalName":
        return customer.company?.legalName || null;
      case "industry":
        return customer.company?.industry || null;
      case "companySize":
        return customer.company?.companySize || null;
      case "description":
        return customer.company?.description || null;
      case "website":
        return customer.company?.website || null;
      case "phone":
        return customer.phone || customer.company?.phone || customer.contact?.phone || null;
      case "email":
        return customer.email || customer.company?.email || customer.contact?.email || null;
      case "addressLine1":
        return customer.company?.addressLine1 || null;
      case "city":
        return customer.company?.city || customer.contact?.city || null;
      case "state":
        return customer.company?.state || null;
      case "country":
        return customer.company?.country || null;
      case "pincode":
        return customer.company?.pincode || null;
      case "position":
        return customer.contact?.position || null;
      default:
        return (customer as any)[fieldName] || null;
    }
  }
}

export const customerEnrichmentService = new CustomerEnrichmentService();

