import { Prisma } from "@prisma/client";

import {
  NormalizedWebhookLeadPayload,
} from "./webhookSourceMapper.service";
import { publishActivitySignal } from "../leadSignalEvent.service";

export async function findDuplicateWebhookLead(
  tx: Prisma.TransactionClient,
  organizationId: string,
  payload: NormalizedWebhookLeadPayload
) {
  if (payload.email) {
    const existing = await tx.lead.findFirst({
      where: {
        organizationId,
        email: payload.email,
      },
    });

    if (existing) {
      return existing;
    }
  }

  if (payload.phone) {
    const existing = await tx.lead.findFirst({
      where: {
        organizationId,
        phone: payload.phone,
      },
    });

    if (existing) {
      return existing;
    }
  }

  return null;
}

export async function createWebhookLeadTags(
  tx: Prisma.TransactionClient,
  leadId: string,
  tags: string[]
) {
  if (!tags.length) {
    return;
  }

  await tx.leadTag.createMany({
    data: tags.map((label) => ({
      leadId,
      label,
    })),
    skipDuplicates: true,
  });
}

export async function createWebhookLeadNote(
  tx: Prisma.TransactionClient,
  leadId: string,
  createdById: string,
  note: string | null
) {
  if (!note) {
    return;
  }

  await tx.leadNote.create({
    data: {
      leadId,
      createdById,
      note,
    },
  });
}

export async function createWebhookStatusHistory(
  tx: Prisma.TransactionClient,
  leadId: string
) {
  await tx.leadStatusHistory.create({
    data: {
      leadId,
      fromStatus: null,
      toStatus: "NEW",
    },
  });
}

export async function createWebhookActivities(
  tx: Prisma.TransactionClient,
  organizationId: string,
  leadId: string,
  createdById: string,
  note: string | null
) {
  const created = await tx.leadActivity.create({
    data: {
      leadId,
      type: "CREATED",
      message: "Lead created from webhook",
      createdById,
    },
  });
  await publishActivitySignal(tx, {
    organizationId, leadId, sourceId: created.id, occurredAt: created.createdAt,
    payload: { activityType: created.type, message: created.message, source: "WEBHOOK" },
  });

  if (!note) {
    return;
  }

  const noteActivity = await tx.leadActivity.create({
    data: {
      leadId,
      type: "NOTE_ADDED",
      message: "Webhook note added",
      createdById,
    },
  });
  await publishActivitySignal(tx, {
    organizationId, leadId, sourceId: noteActivity.id, occurredAt: noteActivity.createdAt,
    payload: { activityType: noteActivity.type, message: noteActivity.message, source: "WEBHOOK" },
  });
}
