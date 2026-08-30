import { PrismaClient, Prisma } from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma";
import {
  normalizeEmail,
  normalizePhone,
  normalizeExternalIdentifier,
} from "../utils/identityNormalization";
import {
  ResolveCustomerInput,
  CustomerResolutionResult,
  CustomerDTO,
} from "../types/customer";

export function formatCustomerDTO(customer: any): CustomerDTO {
  return {
    id: customer.id,
    customerId: customer.id,
    organizationId: customer.organizationId,
    canonicalType: customer.canonicalType,
    name: customer.name,
    email: customer.email,
    normalizedEmail: customer.normalizedEmail,
    phone: customer.phone,
    normalizedPhone: customer.normalizedPhone,
    externalId: customer.externalId,
    externalSystem: customer.externalSystem,
    ownerId: customer.ownerId,
    lifecycleState: customer.lifecycleState,
    identityConfidence: customer.identityConfidence,
    companyId: customer.companyId,
    contactId: customer.contactId,
    leadId: customer.leadId,
    metadata: customer.metadata,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
    owner: customer.owner
      ? {
          id: customer.owner.id,
          name: customer.owner.name,
          email: customer.owner.email,
        }
      : null,
    company: customer.company
      ? {
          id: customer.company.id,
          name: customer.company.name,
          website: customer.company.website,
        }
      : null,
    contact: customer.contact
      ? {
          id: customer.contact.id,
          name: customer.contact.name,
          email: customer.contact.email,
          phone: customer.contact.phone,
        }
      : null,
    lead: customer.lead
      ? {
          id: customer.lead.id,
          name: customer.lead.name,
          status: customer.lead.status,
        }
      : null,
  };
}

/**
 * Resolves an incoming identity payload against canonical customer records
 * for a specific organization/tenant.
 */
export async function resolveCustomerIdentity(
  organizationId: string,
  signals: ResolveCustomerInput,
  tx: Prisma.TransactionClient | PrismaClient = defaultPrisma
): Promise<CustomerResolutionResult> {
  const normEmail = normalizeEmail(signals.email);
  const normPhone = normalizePhone(signals.phone);
  const { system: normSystem, id: normExternalId } = normalizeExternalIdentifier(
    signals.externalSystem,
    signals.externalId
  );

  const orConditions: Prisma.CustomerWhereInput[] = [];

  if (normExternalId && normSystem) {
    orConditions.push({
      externalId: normExternalId,
      externalSystem: normSystem,
    });
  } else if (normExternalId) {
    orConditions.push({
      externalId: normExternalId,
    });
  }

  if (normEmail) {
    orConditions.push({
      normalizedEmail: normEmail,
    });
  }

  if (normPhone) {
    orConditions.push({
      normalizedPhone: normPhone,
    });
  }

  if (signals.contactId) {
    orConditions.push({
      contactId: signals.contactId,
    });
  }

  if (signals.companyId) {
    orConditions.push({
      companyId: signals.companyId,
    });
  }

  if (signals.leadId) {
    orConditions.push({
      leadId: signals.leadId,
    });
  }

  if (orConditions.length === 0) {
    return {
      matched: false,
      customerId: null,
      canonicalType: null,
      ownerId: null,
      lifecycleState: null,
      identityConfidence: 0.0,
      matchReasons: ["NO_IDENTIFIER_SIGNALS_PROVIDED"],
      isAmbiguous: false,
      customer: null,
    };
  }

  // Find all candidate customer matches strictly scoped to organizationId
  const candidateCustomers = await tx.customer.findMany({
    where: {
      organizationId,
      OR: orConditions,
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      company: { select: { id: true, name: true, website: true } },
      contact: { select: { id: true, name: true, email: true, phone: true } },
      lead: { select: { id: true, name: true, status: true } },
    },
  });

  if (candidateCustomers.length === 0) {
    // Check if any existing Contact or Lead in the org has this email/phone and is attached to a customer
    const linkedCustomer = await tx.customer.findFirst({
      where: {
        organizationId,
        OR: [
          ...(normEmail ? [
            { contact: { email: { equals: normEmail, mode: "insensitive" as const } } },
            { lead: { email: { equals: normEmail, mode: "insensitive" as const } } },
          ] : []),
          ...(normPhone ? [
            { contact: { phone: { contains: normPhone } } },
            { lead: { phone: { contains: normPhone } } },
          ] : []),
        ],
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        company: { select: { id: true, name: true, website: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        lead: { select: { id: true, name: true, status: true } },
      },
    });

    if (linkedCustomer) {
      return {
        matched: true,
        customerId: linkedCustomer.id,
        canonicalType: linkedCustomer.canonicalType,
        ownerId: linkedCustomer.ownerId,
        lifecycleState: linkedCustomer.lifecycleState,
        identityConfidence: 0.85,
        matchReasons: ["LINKED_ENTITY_MATCH"],
        isAmbiguous: false,
        customer: formatCustomerDTO(linkedCustomer),
      };
    }

    return {
      matched: false,
      customerId: null,
      canonicalType: null,
      ownerId: null,
      lifecycleState: null,
      identityConfidence: 0.0,
      matchReasons: ["NO_MATCH_FOUND"],
      isAmbiguous: false,
      customer: null,
    };
  }

  // Conflict / Ambiguity Check:
  // If signals match distinct customer records within the tenant
  if (candidateCustomers.length > 1) {
    const candidateIds = candidateCustomers.map((c) => c.id);
    return {
      matched: false,
      customerId: null,
      canonicalType: null,
      ownerId: null,
      lifecycleState: null,
      identityConfidence: 0.0,
      matchReasons: [
        "CONFLICTING_SIGNALS",
        `Signals matched ${candidateCustomers.length} distinct canonical customer records`,
      ],
      isAmbiguous: true,
      candidateCustomerIds: candidateIds,
      customer: null,
    };
  }

  // Single customer match
  const matchedCustomer = candidateCustomers[0];
  const matchReasons: string[] = [];
  let confidenceScore = 0.0;

  const hasExternalMatch = !!(
    normExternalId &&
    matchedCustomer.externalId === normExternalId &&
    (!normSystem || matchedCustomer.externalSystem === normSystem)
  );

  const hasEmailMatch = !!(
    normEmail && matchedCustomer.normalizedEmail === normEmail
  );

  const hasPhoneMatch = !!(
    normPhone && matchedCustomer.normalizedPhone === normPhone
  );

  const hasContactMatch = !!(
    signals.contactId && matchedCustomer.contactId === signals.contactId
  );

  const hasCompanyMatch = !!(
    signals.companyId && matchedCustomer.companyId === signals.companyId
  );

  const hasLeadMatch = !!(
    signals.leadId && matchedCustomer.leadId === signals.leadId
  );

  if (hasExternalMatch) {
    matchReasons.push("EXTERNAL_ID_MATCH");
  }
  if (hasEmailMatch) {
    matchReasons.push("EMAIL_MATCH");
  }
  if (hasPhoneMatch) {
    matchReasons.push("PHONE_MATCH");
  }
  if (hasContactMatch) {
    matchReasons.push("CONTACT_REFERENCE_MATCH");
  }
  if (hasCompanyMatch) {
    matchReasons.push("COMPANY_REFERENCE_MATCH");
  }
  if (hasLeadMatch) {
    matchReasons.push("LEAD_REFERENCE_MATCH");
  }

  // Confidence Calculation
  if (hasExternalMatch && (hasEmailMatch || hasPhoneMatch)) {
    confidenceScore = 1.0;
  } else if (hasEmailMatch && hasPhoneMatch) {
    confidenceScore = 1.0;
  } else if (hasExternalMatch) {
    confidenceScore = 0.95;
  } else if (hasEmailMatch) {
    confidenceScore = 0.95;
  } else if (hasPhoneMatch) {
    confidenceScore = 0.85;
  } else if (hasContactMatch || hasCompanyMatch || hasLeadMatch) {
    confidenceScore = 0.75;
  } else {
    confidenceScore = 0.50;
  }

  return {
    matched: true,
    customerId: matchedCustomer.id,
    canonicalType: matchedCustomer.canonicalType,
    ownerId: matchedCustomer.ownerId,
    lifecycleState: matchedCustomer.lifecycleState,
    identityConfidence: confidenceScore,
    matchReasons,
    isAmbiguous: false,
    customer: formatCustomerDTO(matchedCustomer),
  };
}
