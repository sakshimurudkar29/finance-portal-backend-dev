import { prisma } from "../lib/prisma";
import { ActivityTimelineInput } from "../validators/activity.validator";
import {
  mapActivity,
  mapCall,
  mapEmail,
  mapLeadNote,
  mapMeeting,
  mapWhatsApp,
} from "./timeline.mapper";
import { TimelineResponse } from "../types/timeline.types";

export async function getActivityTimeline(
  organizationId: string,
  input: ActivityTimelineInput
): Promise<TimelineResponse> {
  const [
    activities,
    emails,
    calls,
    meetings,
    whatsAppMessages,
    notes,
  ] = await Promise.all([
    prisma.activity.findMany({
      where: {
        organizationId,
        entityType: input.entityType,
        entityId: input.entityId,
      },
      include: {
        createdBy: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    }),

    prisma.email.findMany({
      where: {
        organizationId,
        ...(input.entityType === "LEAD"
          ? {
              leadId: input.entityId,
            }
          : {}),
        ...(input.entityType === "DEAL"
          ? {
              dealId: input.entityId,
            }
          : {}),
        ...(input.entityType === "CONTACT"
          ? {
              contactId: input.entityId,
            }
          : {}),
      },
      include: {
        sentBy: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    }),

    prisma.call.findMany({
      where: {
        organizationId,
        ...(input.entityType === "CONTACT"
          ? {
              contactId: input.entityId,
            }
          : {}),
      },
    }),

    prisma.meeting.findMany({
      where: {
        organizationId,
        ...(input.entityType === "LEAD"
          ? {
              leadId: input.entityId,
            }
          : {}),
        ...(input.entityType === "DEAL"
          ? {
              dealId: input.entityId,
            }
          : {}),
        ...(input.entityType === "CONTACT"
          ? {
              contactId: input.entityId,
            }
          : {}),
      },
    }),

    prisma.whatsAppMessage.findMany({
      where: {
        conversation: {
          organizationId,
          ...(input.entityType === "LEAD"
            ? {
                leadId: input.entityId,
              }
            : {}),
          ...(input.entityType === "DEAL"
            ? {
                dealId: input.entityId,
              }
            : {}),
          ...(input.entityType === "CONTACT"
            ? {
                contactId: input.entityId,
              }
            : {}),
        },
      },
      include: {
        conversation: true,
      },
    }),

    input.entityType === "LEAD"
      ? prisma.leadNote.findMany({
          where: {
            leadId: input.entityId,
          },
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  let timeline = [
    ...activities.map(mapActivity),
    ...emails.map(mapEmail),
    ...calls.map(mapCall),
    ...meetings.map(mapMeeting),
    ...whatsAppMessages.map(mapWhatsApp),
    ...notes.map(mapLeadNote),
  ];

  if (input.types?.length) {
    const allowed = new Set(input.types);

    timeline = timeline.filter(
      (item) =>
        allowed.has(item.source) ||
        allowed.has(item.type.toUpperCase())
    );
  }

  timeline.sort(
    (a, b) =>
      b.timestamp.getTime() -
      a.timestamp.getTime()
  );

  const startIndex = input.cursor
    ? timeline.findIndex(
        (item) => item.id === input.cursor
      ) + 1
    : 0;

  const sliced = timeline.slice(
    startIndex,
    startIndex + input.limit + 1
  );

  let nextCursor: string | null = null;

  if (sliced.length > input.limit) {
    nextCursor =
      sliced[input.limit].id;

    sliced.pop();
  }

  return {
    data: sliced,
    pagination: {
      limit: input.limit,
      nextCursor,
      hasNext: nextCursor !== null,
    },
  };
}