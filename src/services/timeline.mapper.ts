import { TimelineItem } from "../types/timeline.types";

/**
 * Sanitizes activity message to remove technical markdown (source page URLs/IDs, assignment scope)
 * so non-technical users in CRM activities see clean readable activity text.
 */
export function sanitizeActivityMessage(message?: string | null): string {
  if (!message) return "";

  return message
    .replace(/(?:\r?\n)*---\s*(?:\r?\n)+\*\*Source Page\*\*:[^\r\n]*(?:\r?\n)+\*\*Assignment Scope\*\*:[^\r\n]*/gi, "")
    .replace(/(?:\r?\n)*\*\*Source Page\*\*:[^\r\n]*/gi, "")
    .replace(/(?:\r?\n)*\*\*Assignment Scope\*\*:[^\r\n]*/gi, "")
    .replace(/(?:\r?\n)*(?:Source Page|sourcePageId|pageId)[:\s]+(?:https?:\/\/[^\s]+)?\/workspace\/pages\/[a-z0-9_-]*/gi, "")
    .replace(/\[([^\]]+)\]\((?:https?:\/\/[^\/]+)?\/workspace\/pages\/[^\)]+\)/gi, "$1")
    .replace(/(?:https?:\/\/[^\s\/]+)?\/workspace\/pages\/[a-z0-9_-]+/gi, "Workspace Page")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function mapActivity(activity: any): TimelineItem {
  return {
    id: activity.id,
    source: "ACTIVITY",
    type: activity.type,
    title: activity.type,
    description: sanitizeActivityMessage(activity.message),
    actor: {
      id: activity.createdBy?.id ?? null,
      name: activity.createdBy?.name ?? null,
    },
    timestamp: activity.createdAt,
    metadata: activity.metadata,
  };
}

export function mapEmail(email: any): TimelineItem {
  return {
    id: email.id,
    source: "EMAIL",
    type: "EMAIL",
    title: email.subject,
    description: email.body ?? email.to,
    actor: {
      id: email.sentBy?.id ?? null,
      name: email.sentBy?.name ?? null,
    },
    timestamp: email.createdAt,
    metadata: {
      status: email.status,
      to: email.to,
      cc: email.cc,
      bcc: email.bcc,
    },
  };
}

export function mapCall(call: any): TimelineItem {
  return {
    id: call.id,
    source: "CALL",
    type: "CALL",
    title: call.outcome,
    description: call.notes ?? "",
    actor: {},
    timestamp: call.createdAt,
    metadata: {
      duration: call.duration,
      phoneNumber: call.phoneNumber,
    },
  };
}

export function mapMeeting(meeting: any): TimelineItem {
  return {
    id: meeting.id,
    source: "MEETING",
    type: "MEETING",
    title: meeting.title,
    description:
      meeting.location ??
      meeting.meetingLink ??
      "",
    actor: {},
    timestamp: meeting.startTime,
    metadata: {
      endTime: meeting.endTime,
    },
  };
}

export function mapWhatsApp(message: any): TimelineItem {
  return {
    id: message.id,
    source: "WHATSAPP",
    type: "WHATSAPP",
    title: message.conversation.phoneNumber,
    description: message.message,
    actor: {},
    timestamp: message.createdAt,
    metadata: {
      direction: message.direction,
    },
  };
}

export function mapLeadNote(note: any): TimelineItem {
  return {
    id: note.id,
    source: "NOTE",
    type: "NOTE",
    title: "Lead Note",
    description: note.note,
    actor: {
      id: note.createdBy?.id ?? null,
      name: note.createdBy?.name ?? null,
    },
    timestamp: note.createdAt,
    metadata: {},
  };
}