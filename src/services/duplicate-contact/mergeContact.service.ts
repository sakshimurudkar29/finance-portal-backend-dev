import {
  Contact,
    ActivityEntityType,
} from "@prisma/client";

import { prisma, PrismaTransactionClient } from "../../lib/prisma";

import { AppError } from "../../shared/error";

import {
  MERGE_SUCCESS_MESSAGE,
  MERGE_ACTIVITY_MESSAGE,
  ORGANIZATION_ACTIVITY_TYPE,
} from "./constants";

import {
  buildContactMergePayload,
} from "./helpers/mergeFields";

import {
  mergeRelations,
} from "./relationMerge.service";

import {
  MergeContext,
  MergeContactInput,
  MergeContactResult,
} from "./types";

interface LoadedContacts {
  primaryContact: Contact;

  duplicateContact: Contact;
}

async function loadContactOrThrow(
  tx: PrismaTransactionClient,
  organizationId: string,
  contactId: string
): Promise<Contact> {
  const contact =
    await tx.contact.findFirst({
      where: {
        id: contactId,
        organizationId,
      },
    });

  if (!contact) {
    throw AppError.notFound(
      "Contact not found.",
      "NOT_FOUND"
    );
  }

  return contact;
}

async function loadMergeContacts(
  tx: PrismaTransactionClient,
  input: MergeContactInput
): Promise<LoadedContacts> {
  const [
    primaryContact,
    duplicateContact,
  ] = await Promise.all([
    loadContactOrThrow(
      tx,
      input.organizationId,
      input.primaryContactId
    ),
    loadContactOrThrow(
      tx,
      input.organizationId,
      input.duplicateContactId
    ),
  ]);

  return {
    primaryContact,
    duplicateContact,
  };
}

function validateMerge(
  contacts: LoadedContacts
): void {
  if (
    contacts.primaryContact.id ===
    contacts.duplicateContact.id
  ) {
    throw AppError.badRequest(
      "Primary contact and duplicate contact must be different."
    );
  }
}

function buildMergeContext(
  tx: PrismaTransactionClient,
  input: MergeContactInput,
  contacts: LoadedContacts
): MergeContext {
  return {
    tx,
    organizationId:
      input.organizationId,
    mergedById:
      input.mergedById,
    primaryContact:
      contacts.primaryContact,
    duplicateContact:
      contacts.duplicateContact,
  };
}

export async function mergeContact(
  input: MergeContactInput
): Promise<MergeContactResult> {
  return prisma.$transaction(
    async (tx) => {
      const contacts =
        await loadMergeContacts(
          tx,
          input
        );

      validateMerge(
        contacts
      );

      const context =
        buildMergeContext(
          tx,
          input,
          contacts
        );

      const updateData =
        buildContactMergePayload(
          context.primaryContact,
          context.duplicateContact
        );

      const mergedContact =
        await tx.contact.update({
          where: {
            id: context.primaryContact.id,
          },
          data: updateData,
        });

      context.primaryContact =
        mergedContact;

      await mergeRelations(
        context
      );

      await tx.activity.create({
        data: {
          organizationId:
            context.organizationId,

          entityType:
            ActivityEntityType.CONTACT,

          entityId:
            context.primaryContact.id,

          type:
            ORGANIZATION_ACTIVITY_TYPE,

          message:
            MERGE_ACTIVITY_MESSAGE,

          createdById:
            context.mergedById,

          metadata: {
            primaryContactId:
              context.primaryContact.id,
            primaryContactName:
              context.primaryContact.name,
            mergedContactId:
              context.duplicateContact.id,
            mergedContactName:
              context.duplicateContact.name,
            mergedById:
              context.mergedById,
            mergedAt:
              new Date().toISOString(),
          },
        },
      });

      await tx.contact.delete({
        where: {
          id: context.duplicateContact.id,
        },
      });

      return {
        success: true,

        contact:
          mergedContact,

        mergedContactId:
          mergedContact.id,

        message:
          MERGE_SUCCESS_MESSAGE,
      };
    },
    {
      timeout: 30000,
    }
  );
}