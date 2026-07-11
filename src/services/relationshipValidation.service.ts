import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export async function validateCompany(
  companyId: string | null | undefined,
  organizationId: string
) {
  if (!companyId) return null;

  const company = await prisma.company.findFirst({
    where: {
      id: companyId,
      organizationId,
    },
    select: {
      id: true,
      organizationId: true,
    },
  });

  if (!company) {
    throw AppError.badRequest("Invalid companyId");
  }

  return company;
}

export async function validateContact(
  contactId: string | null | undefined,
  organizationId: string
) {
  if (!contactId) return null;

  const contact = await prisma.contact.findFirst({
    where: {
      id: contactId,
      organizationId,
    },
    select: {
      id: true,
      companyId: true,
      organizationId: true,
    },
  });

  if (!contact) {
    throw AppError.badRequest("Invalid contactId");
  }

  return contact;
}

export async function validateContactCompanyRelation(
  contactId: string | null | undefined,
  companyId: string | null | undefined,
  organizationId: string
) {
  const [contact, company] = await Promise.all([
    validateContact(contactId, organizationId),
    validateCompany(companyId, organizationId),
  ]);

  if (!contact || !company) {
    return;
  }

  if (contact.companyId && contact.companyId !== company.id) {
    throw AppError.badRequest(
      "Contact does not belong to selected company"
    );
  }
}

export async function validateDealRelations(
  organizationId: string,
  contactId?: string | null,
  companyId?: string | null
) {
  const [contact, company] = await Promise.all([
    validateContact(contactId, organizationId),
    validateCompany(companyId, organizationId),
  ]);

  if (
    contact &&
    company &&
    contact.companyId &&
    contact.companyId !== company.id
  ) {
    throw AppError.badRequest(
      "Contact does not belong to selected company"
    );
  }

  return {
    contact,
    company,
  };
}