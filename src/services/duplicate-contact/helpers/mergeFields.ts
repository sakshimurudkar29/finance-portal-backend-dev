import {
  Contact,
  Prisma,
} from "@prisma/client";

import {
  NullableContactField,
} from "../types";

const NULLABLE_FIELDS: readonly NullableContactField[] = [
  "email",
  "phone",
  "companyId",
  "clientId",
];

function isEmpty(
  value: unknown
): boolean {
  if (
    value === null ||
    value === undefined
  ) {
    return true;
  }

  if (typeof value === "string") {
    return value.trim().length === 0;
  }

  return false;
}

function mergeNullableValue<T>(
  primary: T,
  duplicate: T
): T {
  return isEmpty(primary)
    ? duplicate
    : primary;
}

export function mergeNullableFields(
  primaryContact: Contact,
  duplicateContact: Contact
): Prisma.ContactUpdateInput {
  const updateData: Prisma.ContactUpdateInput =
    {};

  const fieldMap: Record<
    NullableContactField,
    keyof Prisma.ContactUpdateInput
  > = {
    email: "email",
    phone: "phone",
    companyId: "company",
    clientId: "client",
  };

  for (const field of NULLABLE_FIELDS) {
    const mergedValue =
      mergeNullableValue(
        primaryContact[field],
        duplicateContact[field]
      );

    if (
      mergedValue ===
      primaryContact[field]
    ) {
      continue;
    }

    switch (fieldMap[field]) {
      case "email":
        updateData.email =
          mergedValue as
            | string
            | null;
        break;

      case "phone":
        updateData.phone =
          mergedValue as
            | string
            | null;
        break;

      case "company":
        updateData.company =
          mergedValue
            ? {
                connect: {
                  id: mergedValue as string,
                },
              }
            : {
                disconnect: true,
              };
        break;

      case "client":
        updateData.client =
          mergedValue
            ? {
                connect: {
                  id: mergedValue as string,
                },
              }
            : {
                disconnect: true,
              };
        break;
    }
  }

  return updateData;
}

export function buildContactMergePayload(
  primaryContact: Contact,
  duplicateContact: Contact
): Prisma.ContactUpdateInput {
  return mergeNullableFields(
    primaryContact,
    duplicateContact
  );
}