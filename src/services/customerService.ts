import { PrismaClient, Prisma, LeadStatus, LeadActivityType, DealStage } from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma";
import { AppError, ErrorCode } from "../shared/error";
import {
  normalizeEmail,
  normalizePhone,
  normalizeExternalIdentifier,
} from "../utils/identityNormalization";
import {
  CreateCustomerInput,
  UpdateCustomerInput,
  CustomerDTO,
  CustomerCanonicalType,
  CustomerLifecycleState,
  ConvertLeadInput,
  ConvertCompanyInput,
} from "../types/customer";
import {
  resolveCustomerIdentity,
  formatCustomerDTO,
} from "./customerResolutionService";
import { lifecycleTimelineProducer } from "./timeline/producers/lifecycle.producer";
import { customerEnrichmentService } from "./customerEnrichment/customerEnrichmentService";

export class CustomerService {
  constructor(private db: PrismaClient = defaultPrisma) {}

  /**
   * Creates a new Canonical Customer identity within an organization.
   */
  async createCustomer(
    organizationId: string,
    input: CreateCustomerInput
  ): Promise<CustomerDTO> {
    if (!input.name || input.name.trim().length === 0) {
      throw AppError.badRequest("Customer name is required.");
    }

    const normEmail = normalizeEmail(input.email);
    const normPhone = normalizePhone(input.phone);
    const { system: normSystem, id: normExternalId } = normalizeExternalIdentifier(
      input.externalSystem,
      input.externalId
    );

    // Validate relationships belong to the same organization
    if (input.ownerId) {
      const owner = await this.db.user.findFirst({
        where: { id: input.ownerId, organizationId },
        select: { id: true },
      });
      if (!owner) {
        throw AppError.badRequest("Specified owner does not belong to this organization.");
      }
    }

    if (input.companyId) {
      const company = await this.db.company.findFirst({
        where: { id: input.companyId, organizationId },
        select: { id: true },
      });
      if (!company) {
        throw AppError.badRequest("Specified company does not belong to this organization.");
      }
    }

    if (input.contactId) {
      const contact = await this.db.contact.findFirst({
        where: { id: input.contactId, organizationId },
        select: { id: true },
      });
      if (!contact) {
        throw AppError.badRequest("Specified contact does not belong to this organization.");
      }
    }

    if (input.leadId) {
      const lead = await this.db.lead.findFirst({
        where: { id: input.leadId, organizationId },
        select: { id: true },
      });
      if (!lead) {
        throw AppError.badRequest("Specified lead does not belong to this organization.");
      }
    }

    // Check for pre-existing unique duplicates in the tenant
    if (normEmail) {
      const existingByEmail = await this.db.customer.findFirst({
        where: { organizationId, normalizedEmail: normEmail },
      });
      if (existingByEmail) {
        throw AppError.conflict(
          `A customer with email "${normEmail}" already exists in this organization.`,
          ErrorCode.CUSTOMER_DUPLICATE
        );
      }
    }

    if (normPhone) {
      const existingByPhone = await this.db.customer.findFirst({
        where: { organizationId, normalizedPhone: normPhone },
      });
      if (existingByPhone) {
        throw AppError.conflict(
          `A customer with phone "${normPhone}" already exists in this organization.`,
          ErrorCode.CUSTOMER_DUPLICATE
        );
      }
    }

    if (normExternalId && normSystem) {
      const existingByExternal = await this.db.customer.findFirst({
        where: {
          organizationId,
          externalSystem: normSystem,
          externalId: normExternalId,
        },
      });
      if (existingByExternal) {
        throw AppError.conflict(
          `A customer with external ID "${normExternalId}" in system "${normSystem}" already exists.`,
          ErrorCode.CUSTOMER_DUPLICATE
        );
      }
    }

    try {
      const created = await this.db.customer.create({
        data: {
          organizationId,
          name: input.name.trim(),
          email: input.email ? input.email.trim() : null,
          normalizedEmail: normEmail,
          phone: input.phone ? input.phone.trim() : null,
          normalizedPhone: normPhone,
          externalId: normExternalId,
          externalSystem: normSystem,
          canonicalType: input.canonicalType ?? CustomerCanonicalType.INDIVIDUAL,
          ownerId: input.ownerId ?? null,
          lifecycleState: input.lifecycleState ?? CustomerLifecycleState.PROSPECT,
          identityConfidence: 1.0,
          companyId: input.companyId ?? null,
          contactId: input.contactId ?? null,
          leadId: input.leadId ?? null,
          doNotContact: input.doNotContact ?? false,
          preferredChannel: input.preferredChannel ?? null,
          language: input.language ?? null,
          timezone: input.timezone ?? null,
          consentStatus: input.consentStatus ?? null,
          importantDates: input.importantDates ? (input.importantDates as any) : undefined,
          team: input.team ?? null,
          accountPlan: input.accountPlan ?? null,
          preferences: input.preferences ? (input.preferences as any) : undefined,
          metadata: input.metadata === null ? Prisma.JsonNull : (input.metadata ?? undefined),
        },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      });

      return formatCustomerDTO(created);
    } catch (err: any) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw AppError.conflict(
          "A customer with one of these identifiers already exists in this organization.",
          ErrorCode.CUSTOMER_DUPLICATE
        );
      }
      throw err;
    }
  }

  /**
   * Retrieves a single customer by ID, strictly scoped to the tenant.
   */
  async getCustomerById(
    organizationId: string,
    customerId: string
  ): Promise<CustomerDTO> {
    const customer = await this.db.customer.findFirst({
      where: {
        id: customerId,
        organizationId,
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        company: { select: { id: true, name: true, website: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        lead: { select: { id: true, name: true, status: true } },
      },
    });

    if (!customer) {
      throw AppError.notFound(
        "Customer not found or belongs to another organization.",
        ErrorCode.CUSTOMER_NOT_FOUND
      );
    }

    return formatCustomerDTO(customer);
  }

  /**
   * Retrieves a paginated list of customers for a tenant with optional filtering.
   */
  async listCustomers(
    organizationId: string,
    params: {
      page?: number;
      limit?: number;
      search?: string;
      lifecycleState?: CustomerLifecycleState;
      canonicalType?: CustomerCanonicalType;
      ownerId?: string;
    }
  ) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.CustomerWhereInput = {
      organizationId,
    };

    if (params.lifecycleState) {
      where.lifecycleState = params.lifecycleState;
    }

    if (params.canonicalType) {
      where.canonicalType = params.canonicalType;
    }

    if (params.ownerId) {
      where.ownerId = params.ownerId;
    }

    if (params.search) {
      const q = params.search.trim();
      const normQEmail = normalizeEmail(q);
      const normQPhone = normalizePhone(q);

      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
        { externalId: { contains: q, mode: "insensitive" } },
        ...(normQEmail ? [{ normalizedEmail: normQEmail }] : []),
        ...(normQPhone ? [{ normalizedPhone: normQPhone }] : []),
      ];
    }

    const [data, total] = await Promise.all([
      this.db.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      }),
      this.db.customer.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      data: data.map(formatCustomerDTO),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  /**
   * Updates an existing customer identity.
   */
  async updateCustomer(
    organizationId: string,
    customerId: string,
    input: UpdateCustomerInput,
    userId?: string
  ): Promise<CustomerDTO> {
    const existing = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
    });

    if (!existing) {
      throw AppError.notFound(
        "Customer not found.",
        ErrorCode.CUSTOMER_NOT_FOUND
      );
    }

    const normEmail = input.email !== undefined ? normalizeEmail(input.email) : existing.normalizedEmail;
    const normPhone = input.phone !== undefined ? normalizePhone(input.phone) : existing.normalizedPhone;
    const normExternal = normalizeExternalIdentifier(
      input.externalSystem !== undefined ? input.externalSystem : existing.externalSystem,
      input.externalId !== undefined ? input.externalId : existing.externalId
    );

    if (input.ownerId) {
      const owner = await this.db.user.findFirst({
        where: { id: input.ownerId, organizationId },
        select: { id: true },
      });
      if (!owner) throw AppError.badRequest("Specified owner does not belong to this organization.");
    }

    if (input.companyId) {
      const company = await this.db.company.findFirst({
        where: { id: input.companyId, organizationId },
        select: { id: true },
      });
      if (!company) throw AppError.badRequest("Specified company does not belong to this organization.");
    }

    if (input.contactId) {
      const contact = await this.db.contact.findFirst({
        where: { id: input.contactId, organizationId },
        select: { id: true },
      });
      if (!contact) throw AppError.badRequest("Specified contact does not belong to this organization.");
    }

    if (input.leadId) {
      const lead = await this.db.lead.findFirst({
        where: { id: input.leadId, organizationId },
        select: { id: true },
      });
      if (!lead) throw AppError.badRequest("Specified lead does not belong to this organization.");
    }

    // Check duplicate email collision with other customer records
    if (normEmail && normEmail !== existing.normalizedEmail) {
      const duplicate = await this.db.customer.findFirst({
        where: { organizationId, normalizedEmail: normEmail, NOT: { id: customerId } },
      });
      if (duplicate) {
        throw AppError.conflict(
          `Another customer with email "${normEmail}" already exists.`,
          ErrorCode.CUSTOMER_DUPLICATE
        );
      }
    }

    // Check duplicate phone collision
    if (normPhone && normPhone !== existing.normalizedPhone) {
      const duplicate = await this.db.customer.findFirst({
        where: { organizationId, normalizedPhone: normPhone, NOT: { id: customerId } },
      });
      if (duplicate) {
        throw AppError.conflict(
          `Another customer with phone "${normPhone}" already exists.`,
          ErrorCode.CUSTOMER_DUPLICATE
        );
      }
    }

    try {
      const updated = await this.db.customer.update({
        where: { id: customerId },
        data: {
          name: input.name !== undefined ? input.name.trim() : existing.name,
          email: input.email !== undefined ? (input.email ? input.email.trim() : null) : existing.email,
          normalizedEmail: normEmail,
          phone: input.phone !== undefined ? (input.phone ? input.phone.trim() : null) : existing.phone,
          normalizedPhone: normPhone,
          externalId: normExternal.id,
          externalSystem: normExternal.system,
          canonicalType: input.canonicalType ?? existing.canonicalType,
          ownerId: input.ownerId !== undefined ? input.ownerId : existing.ownerId,
          lifecycleState: input.lifecycleState ?? existing.lifecycleState,
          companyId: input.companyId !== undefined ? input.companyId : existing.companyId,
          contactId: input.contactId !== undefined ? input.contactId : existing.contactId,
          leadId: input.leadId !== undefined ? input.leadId : existing.leadId,
          doNotContact: input.doNotContact !== undefined ? input.doNotContact : existing.doNotContact,
          preferredChannel: input.preferredChannel !== undefined ? input.preferredChannel : existing.preferredChannel,
          language: input.language !== undefined ? input.language : existing.language,
          timezone: input.timezone !== undefined ? input.timezone : existing.timezone,
          consentStatus: input.consentStatus !== undefined ? input.consentStatus : existing.consentStatus,
          importantDates: input.importantDates !== undefined ? (input.importantDates as any) : undefined,
          team: input.team !== undefined ? input.team : existing.team,
          accountPlan: input.accountPlan !== undefined ? input.accountPlan : existing.accountPlan,
          preferences: input.preferences !== undefined ? (input.preferences as any) : undefined,
          metadata: input.metadata === null ? Prisma.JsonNull : (input.metadata !== undefined ? input.metadata : undefined),
        },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      });

      if (input.lifecycleState && input.lifecycleState !== existing.lifecycleState) {
        lifecycleTimelineProducer.emitStageChange(
          organizationId,
          customerId,
          existing.lifecycleState,
          input.lifecycleState,
          new Date()
        ).catch(e => console.error("Lifecycle timeline event failed:", e));
      }

      // Mark user-corrected fields in CustomerEnrichmentField to protect from provider overwrites
      if (Object.keys(input).length > 0) {
        await customerEnrichmentService.markUserOverrides(
          organizationId,
          customerId,
          input,
          userId,
          this.db
        ).catch((e) => console.error("Enrichment markUserOverrides failed:", e));
      }

      return formatCustomerDTO(updated);
    } catch (err: any) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw AppError.conflict(
          "A customer with one of these identifiers already exists in this organization.",
          ErrorCode.CUSTOMER_DUPLICATE
        );
      }
      throw err;
    }
  }

  /**
   * Converts a Lead to a Contact & Canonical Customer identity.
   * Preserves existing customer identity if already resolved, or creates a new stable customer.
   */
  async convertLeadToContact(
    organizationId: string,
    userId: string,
    input: ConvertLeadInput
  ) {
    const lead = await this.db.lead.findFirst({
      where: { id: input.leadId, organizationId },
    });

    if (!lead) {
      throw AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND);
    }

    if (input.companyId) {
      const company = await this.db.company.findFirst({
        where: { id: input.companyId, organizationId },
      });
      if (!company) {
        throw AppError.badRequest("Company does not belong to this organization.");
      }
    }

    if (input.ownerId) {
      const owner = await this.db.user.findFirst({
        where: { id: input.ownerId, organizationId },
      });
      if (!owner) {
        throw AppError.badRequest("Specified owner does not belong to this organization.");
      }
    }

    // Resolve identity to see if a canonical customer already exists
    const resolution = await resolveCustomerIdentity(
      organizationId,
      {
        email: lead.email,
        phone: lead.phone,
        leadId: lead.id,
      },
      this.db
    );

    return await this.db.$transaction(async (tx) => {
      let canonicalCustomer: any;

      if (resolution.matched && resolution.customerId) {
        // Reuse and upgrade existing Canonical Customer
        canonicalCustomer = await tx.customer.update({
          where: { id: resolution.customerId },
          data: {
            leadId: lead.id,
            companyId: input.companyId || undefined,
            lifecycleState: CustomerLifecycleState.QUALIFIED,
            ownerId: input.ownerId || undefined,
          },
        });
      } else {
        // Create new Canonical Customer
        const normEmail = normalizeEmail(lead.email);
        const normPhone = normalizePhone(lead.phone);

        canonicalCustomer = await tx.customer.create({
          data: {
            organizationId,
            name: lead.name,
            email: lead.email,
            normalizedEmail: normEmail,
            phone: lead.phone,
            normalizedPhone: normPhone,
            canonicalType: CustomerCanonicalType.INDIVIDUAL,
            lifecycleState: CustomerLifecycleState.QUALIFIED,
            identityConfidence: 1.0,
            ownerId: input.ownerId || lead.assignedToId || null,
            companyId: input.companyId || null,
            leadId: lead.id,
          },
        });
      }

      // Check if Contact already exists for this email in the organization
      let contact = lead.email
        ? await tx.contact.findFirst({
            where: { email: lead.email, organizationId },
          })
        : null;

      if (contact) {
        contact = await tx.contact.update({
          where: { id: contact.id },
          data: {
            companyId: input.companyId || contact.companyId,
            phone: lead.phone || contact.phone,
          },
        });
      } else {
        contact = await tx.contact.create({
          data: {
            organizationId,
            name: lead.name,
            email: lead.email,
            phone: lead.phone,
            companyId: input.companyId || null,
          },
        });
      }

      // Link contact to canonical customer
      canonicalCustomer = await tx.customer.update({
        where: { id: canonicalCustomer.id },
        data: { contactId: contact.id },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      });

      // Update Lead status and log activity
      const previousStatus = lead.status;
      const updatedLead = await tx.lead.update({
        where: { id: lead.id },
        data: {
          status: LeadStatus.WON,
        },
      });

      if (previousStatus !== LeadStatus.WON) {
        await tx.leadStatusHistory.create({
          data: {
            leadId: lead.id,
            fromStatus: previousStatus,
            toStatus: LeadStatus.WON,
          },
        });
      }

      await tx.leadActivity.create({
        data: {
          leadId: lead.id,
          type: LeadActivityType.STATUS_CHANGED,
          message: `Lead converted to Contact and linked to Canonical Customer (${canonicalCustomer.id})`,
          createdById: userId,
        },
      });

      // Optionally create a deal
      let deal: any = null;
      if (input.createDeal) {
        deal = await tx.deal.create({
          data: {
            organizationId,
            name: input.dealName || `${lead.name} Deal`,
            stage: DealStage.NEW,
            amount: input.dealAmount || 0,
            currency: "USD",
            assignedToId: input.ownerId || lead.assignedToId || null,
            leadId: lead.id,
            contactId: contact.id,
            companyId: input.companyId || null,
            customerId: canonicalCustomer.id,
            sourceSystem: "LEAD_CONVERSION",
          },
        });
      }

      return {
        customer: formatCustomerDTO(canonicalCustomer),
        contact,
        lead: updatedLead,
        deal,
      };
    });
  }

  /**
   * Converts a Company to a Canonical Customer identity.
   */
  async convertCompanyToCustomer(
    organizationId: string,
    userId: string,
    input: ConvertCompanyInput
  ) {
    const company = await this.db.company.findFirst({
      where: { id: input.companyId, organizationId },
    });

    if (!company) {
      throw AppError.notFound("Company not found.", ErrorCode.NOT_FOUND);
    }

    if (input.ownerId) {
      const owner = await this.db.user.findFirst({
        where: { id: input.ownerId, organizationId },
      });
      if (!owner) {
        throw AppError.badRequest("Specified owner does not belong to this organization.");
      }
    }

    // Check if canonical customer already exists for this company
    const existing = await this.db.customer.findFirst({
      where: { companyId: company.id, organizationId },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        company: { select: { id: true, name: true, website: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        lead: { select: { id: true, name: true, status: true } },
      },
    });

    if (existing) {
      // Update state if needed
      const updated = await this.db.customer.update({
        where: { id: existing.id },
        data: {
          lifecycleState: input.lifecycleState || CustomerLifecycleState.ACTIVE,
          ownerId: input.ownerId || existing.ownerId,
        },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      });
      return formatCustomerDTO(updated);
    }

    const created = await this.db.customer.create({
      data: {
        organizationId,
        name: company.name,
        companyId: company.id,
        canonicalType: input.canonicalType || CustomerCanonicalType.ORGANIZATION,
        lifecycleState: input.lifecycleState || CustomerLifecycleState.ACTIVE,
        identityConfidence: 1.0,
        ownerId: input.ownerId || null,
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        company: { select: { id: true, name: true, website: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        lead: { select: { id: true, name: true, status: true } },
      },
    });

    return formatCustomerDTO(created);
  }

  /**
   * Deletes a customer identity scoped to the tenant.
   */
  async deleteCustomer(
    organizationId: string,
    customerId: string
  ): Promise<{ success: boolean }> {
    const existing = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
    });

    if (!existing) {
      throw AppError.notFound(
        "Customer not found.",
        ErrorCode.CUSTOMER_NOT_FOUND
      );
    }

    await this.db.customer.delete({
      where: { id: customerId },
    });

    return { success: true };
  }

  /**
   * Merges multiple duplicate customer records (loserIds) into a surviving customer (survivorId)
   * with deterministic field survivorship, foreign key repointing, and audit tracking.
   */
  async mergeCustomers(
    organizationId: string,
    userId: string,
    input: {
      survivorId?: string;
      loserIds: string[];
      fieldOverrides?: Record<string, any>;
    }
  ): Promise<{ customer: CustomerDTO; audit: any }> {
    const survivorId = input.survivorId;
    const loserIds = input.loserIds || [];

    if (!survivorId) {
      throw AppError.badRequest("Survivor customer ID is required.");
    }
    if (!Array.isArray(loserIds) || loserIds.length === 0) {
      throw AppError.badRequest("At least one loser customer ID must be provided.");
    }

    if (loserIds.includes(survivorId)) {
      throw new AppError(
        ErrorCode.CUSTOMER_SELF_MERGE,
        "Cannot merge a customer into itself.",
        400
      );
    }

    return await this.db.$transaction(async (tx) => {
      // 1. Validate survivor belongs to organization
      const survivor = await tx.customer.findFirst({
        where: { id: survivorId, organizationId },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      });

      if (!survivor) {
        throw AppError.notFound("Survivor customer not found in this organization.", ErrorCode.CUSTOMER_NOT_FOUND);
      }

      if (survivor.isMerged) {
        throw new AppError(
          ErrorCode.CUSTOMER_ALREADY_MERGED,
          `Survivor customer '${survivorId}' is already merged into '${survivor.mergedIntoId}'.`,
          400
        );
      }

      // 2. Validate all losers belong to organization
      const losers = await tx.customer.findMany({
        where: {
          id: { in: loserIds },
          organizationId,
        },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      });

      if (losers.length !== loserIds.length) {
        const foundIds = new Set(losers.map((l) => l.id));
        const missingIds = loserIds.filter((id) => !foundIds.has(id));
        throw AppError.notFound(
          `One or more loser customers were not found in this organization: ${missingIds.join(", ")}`,
          ErrorCode.CUSTOMER_NOT_FOUND
        );
      }

      for (const loser of losers) {
        if (loser.isMerged) {
          throw new AppError(
            ErrorCode.CUSTOMER_ALREADY_MERGED,
            `Loser customer '${loser.id}' has already been merged into '${loser.mergedIntoId}'.`,
            400
          );
        }
      }

      // 3. Deterministic Field Survivorship Precedence
      const overrides = input.fieldOverrides || {};
      const changes: Array<{
        field: string;
        previousValue: any;
        newValue: any;
        winningRecord: string;
        reason: string;
      }> = [];

      const evaluateField = (
        fieldName: string,
        survivorVal: any,
        overrideVal: any,
        loserResolver: () => { val: any; sourceId: string }
      ) => {
        let finalVal = survivorVal;
        let winner = survivor.id;
        let reason = "PRESERVED_SURVIVOR_VALUE";

        if (overrideVal !== undefined) {
          finalVal = overrideVal;
          winner = "MANUAL_OVERRIDE";
          reason = "EXPLICIT_FIELD_OVERRIDE";
        } else if (survivorVal === null || survivorVal === undefined || survivorVal === "") {
          const { val: loserVal, sourceId } = loserResolver();
          if (loserVal !== null && loserVal !== undefined && loserVal !== "") {
            finalVal = loserVal;
            winner = sourceId;
            reason = "SURVIVED_FROM_NON_EMPTY_LOSER";
          }
        }

        if (finalVal !== survivorVal) {
          changes.push({
            field: fieldName,
            previousValue: survivorVal,
            newValue: finalVal,
            winningRecord: winner,
            reason,
          });
        }

        return finalVal;
      };

      const getFirstNonEmptyLoser = (field: string) => {
        for (const l of losers) {
          const val = (l as any)[field];
          if (val !== null && val !== undefined && val !== "") {
            return { val, sourceId: l.id };
          }
        }
        return { val: null, sourceId: survivor.id };
      };

      const newName = evaluateField("name", survivor.name, overrides.name, () => getFirstNonEmptyLoser("name"));
      const newEmail = evaluateField("email", survivor.email, overrides.email, () => getFirstNonEmptyLoser("email"));
      const newPhone = evaluateField("phone", survivor.phone, overrides.phone, () => getFirstNonEmptyLoser("phone"));
      const newCanonicalType = evaluateField("canonicalType", survivor.canonicalType, overrides.canonicalType, () => getFirstNonEmptyLoser("canonicalType"));
      const newLifecycleState = evaluateField("lifecycleState", survivor.lifecycleState, overrides.lifecycleState, () => getFirstNonEmptyLoser("lifecycleState"));
      const newOwnerId = evaluateField("ownerId", survivor.ownerId, overrides.ownerId, () => getFirstNonEmptyLoser("ownerId"));
      const newCompanyId = evaluateField("companyId", survivor.companyId, overrides.companyId, () => getFirstNonEmptyLoser("companyId"));
      const newContactId = evaluateField("contactId", survivor.contactId, overrides.contactId, () => getFirstNonEmptyLoser("contactId"));
      const newLeadId = evaluateField("leadId", survivor.leadId, overrides.leadId, () => getFirstNonEmptyLoser("leadId"));
      const newDoNotContact = evaluateField("doNotContact", survivor.doNotContact, overrides.doNotContact, () => {
        const anyDnc = losers.find((l) => l.doNotContact === true);
        return anyDnc ? { val: true, sourceId: anyDnc.id } : { val: false, sourceId: survivor.id };
      });
      const newPreferredChannel = evaluateField("preferredChannel", survivor.preferredChannel, overrides.preferredChannel, () => getFirstNonEmptyLoser("preferredChannel"));
      const newLanguage = evaluateField("language", survivor.language, overrides.language, () => getFirstNonEmptyLoser("language"));
      const newTimezone = evaluateField("timezone", survivor.timezone, overrides.timezone, () => getFirstNonEmptyLoser("timezone"));
      const newConsentStatus = evaluateField("consentStatus", survivor.consentStatus, overrides.consentStatus, () => getFirstNonEmptyLoser("consentStatus"));
      const newTeam = evaluateField("team", survivor.team, overrides.team, () => getFirstNonEmptyLoser("team"));
      const newAccountPlan = evaluateField("accountPlan", survivor.accountPlan, overrides.accountPlan, () => getFirstNonEmptyLoser("accountPlan"));

      // 4. Repoint dependent entity relations
      const dealRepoint = await tx.deal.updateMany({
        where: { customerId: { in: loserIds }, organizationId },
        data: { customerId: survivorId },
      });

      let timelineRepoint = { count: 0 };
      try {
        timelineRepoint = await (tx as any).customerTimelineEvent.updateMany({
          where: { customerId: { in: loserIds }, organizationId },
          data: { customerId: survivorId },
        });
      } catch {
        // Optional
      }

      let graphRepoint = { count: 0 };
      try {
        graphRepoint = await (tx as any).customerGraphNode.updateMany({
          where: { refId: { in: loserIds }, organizationId },
          data: { refId: survivorId },
        });
      } catch {
        // Optional
      }

      // Reconcile and repoint customer enrichment fields
      try {
        await customerEnrichmentService.repointEnrichmentOnMerge(
          tx,
          organizationId,
          survivorId,
          loserIds
        );
      } catch (err) {
        console.error("Enrichment repointing during merge failed:", err);
      }

      // If fieldOverrides were explicitly supplied in merge, record them as user overrides
      if (input.fieldOverrides && Object.keys(input.fieldOverrides).length > 0) {
        try {
          await customerEnrichmentService.markUserOverrides(
            organizationId,
            survivorId,
            input.fieldOverrides,
            userId,
            tx
          );
        } catch (err) {
          console.error("Enrichment markUserOverrides during merge failed:", err);
        }
      }

      // 5. Update Survivor Customer Record
      const updatedSurvivor = await tx.customer.update({
        where: { id: survivorId },
        data: {
          name: newName,
          email: newEmail,
          normalizedEmail: normalizeEmail(newEmail),
          phone: newPhone,
          normalizedPhone: normalizePhone(newPhone),
          canonicalType: newCanonicalType,
          lifecycleState: newLifecycleState,
          ownerId: newOwnerId,
          companyId: newCompanyId,
          contactId: newContactId,
          leadId: newLeadId,
          doNotContact: newDoNotContact,
          preferredChannel: newPreferredChannel,
          language: newLanguage,
          timezone: newTimezone,
          consentStatus: newConsentStatus,
          team: newTeam,
          accountPlan: newAccountPlan,
          importantDates: (overrides.importantDates !== undefined ? overrides.importantDates : survivor.importantDates) as any,
          preferences: (overrides.preferences !== undefined ? overrides.preferences : survivor.preferences) as any,
          metadata: (overrides.metadata !== undefined ? overrides.metadata : survivor.metadata) as any,
        },
        include: {
          owner: { select: { id: true, name: true, email: true } },
          company: { select: { id: true, name: true, website: true } },
          contact: { select: { id: true, name: true, email: true, phone: true } },
          lead: { select: { id: true, name: true, status: true } },
        },
      });

      // 6. Mark Losers as Merged
      await tx.customer.updateMany({
        where: { id: { in: loserIds } },
        data: {
          isMerged: true,
          mergedIntoId: survivorId,
        },
      });

      // 7. Create CustomerMergeAudit record
      const repointedCounts = {
        deals: dealRepoint.count,
        contacts: losers.filter((l) => l.contactId).length,
        leads: losers.filter((l) => l.leadId).length,
        timelineEvents: timelineRepoint.count,
        graphNodes: graphRepoint.count,
      };

      const auditRecord = await tx.customerMergeAudit.create({
        data: {
          organizationId,
          survivorId,
          loserIds,
          fieldOverrides: overrides ? (overrides as any) : null,
          changes: changes as any,
          repointedCounts: repointedCounts as any,
          mergedById: userId || null,
        },
        include: {
          mergedBy: { select: { id: true, name: true, email: true } },
        },
      });

      return {
        customer: formatCustomerDTO(updatedSurvivor),
        audit: {
          id: auditRecord.id,
          organizationId: auditRecord.organizationId,
          survivorId: auditRecord.survivorId,
          survivorName: survivor.name,
          loserIds: auditRecord.loserIds,
          loserNames: losers.map((l) => l.name || l.email || l.id),
          fieldOverrides: auditRecord.fieldOverrides,
          changes: auditRecord.changes,
          repointedCounts: auditRecord.repointedCounts,
          mergedById: auditRecord.mergedById,
          mergedBy: auditRecord.mergedBy,
          createdAt: auditRecord.createdAt,
        },
      };
    });
  }

  /**
   * Retrieves merge audit history for a customer as survivor or loser.
   */
  async getMergeAudits(
    organizationId: string,
    customerId: string
  ): Promise<any[]> {
    const customer = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
    });

    if (!customer) {
      throw AppError.notFound("Customer not found.", ErrorCode.CUSTOMER_NOT_FOUND);
    }

    const audits = await this.db.customerMergeAudit.findMany({
      where: {
        organizationId,
        OR: [
          { survivorId: customerId },
          { loserIds: { has: customerId } },
        ],
      },
      include: {
        mergedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const customerIdsToResolve = Array.from(
      new Set(audits.flatMap((a) => [a.survivorId, ...a.loserIds]))
    );

    const relatedCustomers =
      customerIdsToResolve.length > 0
        ? await this.db.customer.findMany({
            where: { id: { in: customerIdsToResolve }, organizationId },
            select: { id: true, name: true, email: true },
          })
        : [];

    const nameMap = new Map(
      (relatedCustomers || []).map((c) => [c.id, c.name || c.email || c.id])
    );

    return audits.map((a) => ({
      id: a.id,
      organizationId: a.organizationId,
      survivorId: a.survivorId,
      survivorName: nameMap.get(a.survivorId) || a.survivorId,
      loserIds: a.loserIds,
      loserNames: a.loserIds.map((lid) => nameMap.get(lid) || lid),
      fieldOverrides: a.fieldOverrides,
      changes: a.changes,
      repointedCounts: a.repointedCounts,
      mergedById: a.mergedById,
      mergedBy: a.mergedBy,
      createdAt: a.createdAt,
    }));
  }

  /**
   * Gets normalized customer preferences.
   */
  async getCustomerPreferences(
    organizationId: string,
    customerId: string
  ): Promise<any> {
    const customer = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
    });

    if (!customer) {
      throw AppError.notFound("Customer not found.", ErrorCode.CUSTOMER_NOT_FOUND);
    }

    return {
      customerId: customer.id,
      organizationId: customer.organizationId,
      language: customer.language,
      timezone: customer.timezone,
      preferredChannel: customer.preferredChannel,
      consentStatus: customer.consentStatus,
      doNotContact: customer.doNotContact,
      importantDates: customer.importantDates,
      preferences: customer.preferences,
      updatedAt: customer.updatedAt,
    };
  }

  /**
   * Updates customer preferences and consent status.
   */
  async updateCustomerPreferences(
    organizationId: string,
    customerId: string,
    input: {
      language?: string | null;
      timezone?: string | null;
      preferredChannel?: string | null;
      consentStatus?: string | null;
      doNotContact?: boolean;
      importantDates?: Record<string, any> | null;
      preferences?: Record<string, any> | null;
    },
    userId?: string
  ): Promise<any> {
    const existing = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
    });

    if (!existing) {
      throw AppError.notFound("Customer not found.", ErrorCode.CUSTOMER_NOT_FOUND);
    }

    if (input.language !== undefined && input.language !== null && input.language.trim().length > 35) {
      throw new AppError(ErrorCode.CUSTOMER_INVALID_PREFERENCE, "Invalid language tag. Must be 35 characters or less.", 400);
    }

    if (input.timezone !== undefined && input.timezone !== null && input.timezone.trim().length > 64) {
      throw new AppError(ErrorCode.CUSTOMER_INVALID_PREFERENCE, "Invalid timezone string.", 400);
    }

    const updated = await this.db.customer.update({
      where: { id: customerId },
      data: {
        ...(input.language !== undefined && { language: input.language }),
        ...(input.timezone !== undefined && { timezone: input.timezone }),
        ...(input.preferredChannel !== undefined && { preferredChannel: input.preferredChannel }),
        ...(input.consentStatus !== undefined && { consentStatus: input.consentStatus }),
        ...(input.doNotContact !== undefined && { doNotContact: input.doNotContact }),
        ...(input.importantDates !== undefined && { importantDates: input.importantDates as any }),
        ...(input.preferences !== undefined && { preferences: input.preferences as any }),
      },
    });

    if (Object.keys(input).length > 0) {
      await customerEnrichmentService.markUserOverrides(
        organizationId,
        customerId,
        input,
        userId,
        this.db
      ).catch((e) => console.error("Enrichment markUserOverrides failed:", e));
    }

    return {
      customerId: updated.id,
      organizationId: updated.organizationId,
      language: updated.language,
      timezone: updated.timezone,
      preferredChannel: updated.preferredChannel,
      consentStatus: updated.consentStatus,
      doNotContact: updated.doNotContact,
      importantDates: updated.importantDates,
      preferences: updated.preferences,
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Updates customer owner, team, and account plan.
   */
  async updateCustomerOwnership(
    organizationId: string,
    customerId: string,
    input: {
      ownerId?: string | null;
      team?: string | null;
      accountPlan?: string | null;
    }
  ): Promise<CustomerDTO> {
    const existing = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
    });

    if (!existing) {
      throw AppError.notFound("Customer not found.", ErrorCode.CUSTOMER_NOT_FOUND);
    }

    if (input.ownerId) {
      const owner = await this.db.user.findFirst({
        where: { id: input.ownerId, organizationId },
        select: { id: true },
      });
      if (!owner) {
        throw AppError.badRequest("Specified owner does not belong to this organization.");
      }
    }

    const updated = await this.db.customer.update({
      where: { id: customerId },
      data: {
        ...(input.ownerId !== undefined && { ownerId: input.ownerId }),
        ...(input.team !== undefined && { team: input.team }),
        ...(input.accountPlan !== undefined && { accountPlan: input.accountPlan }),
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        company: { select: { id: true, name: true, website: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        lead: { select: { id: true, name: true, status: true } },
      },
    });

    return formatCustomerDTO(updated);
  }

  /**
   * Server-side consent guard to block outbound actions if doNotContact is active.
   * Accepts either customerId string or an object with { customerId?, email?, phone? }.
   */
  async assertCanContactCustomer(
    organizationId: string,
    target: { customerId?: string; email?: string; phone?: string } | string
  ): Promise<void> {
    const customerId = typeof target === "string" ? target : target.customerId;
    const email = typeof target === "object" ? target.email : undefined;
    const phone = typeof target === "object" ? target.phone : undefined;

    const normEmail = normalizeEmail(email);
    const normPhone = normalizePhone(phone);

    const conditions: Prisma.CustomerWhereInput[] = [];
    if (customerId) conditions.push({ id: customerId });
    if (normEmail) conditions.push({ normalizedEmail: normEmail });
    if (normPhone) conditions.push({ normalizedPhone: normPhone });

    if (conditions.length === 0) return;

    const customer = await this.db.customer.findFirst({
      where: {
        organizationId,
        OR: conditions,
      },
      select: { id: true, doNotContact: true, name: true },
    });

    if (customer && customer.doNotContact) {
      throw new AppError(
        ErrorCode.CUSTOMER_DO_NOT_CONTACT,
        `Outbound communication blocked: Customer '${customer.name}' (${customer.id}) has active doNotContact preference.`,
        400
      );
    }
  }
}

export const customerService = new CustomerService();

