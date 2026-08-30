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
    input: UpdateCustomerInput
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
}

export const customerService = new CustomerService();

