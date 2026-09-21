import { NotificationTemplateDefinition } from "../templateTypes";
import { buildStandardEmailHtml } from "../templateHelpers";

export const dealTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "DEAL.CREATED",
    renderInApp: (event) => ({
      title: "New deal created",
      message: `Deal "${event.payload?.dealName || "A deal"}" was created`,
      type: "INFO",
    }),
  },
  {
    eventType: "DEAL.STAGE_CHANGED",
    renderInApp: (event) => ({
      title: "Deal stage updated",
      message: `Deal "${event.payload?.dealName || "Deal"}" moved to ${event.payload?.newStage || event.payload?.stage || "new stage"}`,
      type: "INFO",
    }),
  },
  {
    eventType: "DEAL.WON",
    renderInApp: (event) => ({
      title: "Deal Won!",
      message: `Deal ${event.payload?.dealName || ""} won for $${event.payload?.amount || 0}`,
      type: "SUCCESS",
    }),
  },
  {
    eventType: "DEAL.LOST",
    renderInApp: (event) => ({
      title: "Deal lost",
      message: `Deal "${event.payload?.dealName || "Deal"}" was marked as lost`,
      type: "WARNING",
    }),
  },
  {
    eventType: "DEAL.VALUE_UPDATED",
    renderInApp: (event) => ({
      title: "Deal value updated",
      message: `Deal "${event.payload?.dealName || "Deal"}" value updated to $${event.payload?.amount || 0}`,
      type: "INFO",
    }),
  },
  {
    eventType: "DEAL.NOTE_ADDED",
    renderInApp: (event) => {
      const dealTitle = event.payload?.dealTitle || event.payload?.dealName || "Deal";
      const actor = event.actor?.name || event.payload?.actorName || "A team member";
      return {
        title: `New note added to deal ${dealTitle}`,
        message: `${actor} added a note to deal "${dealTitle}": ${event.payload?.note ? `"${event.payload.note.slice(0, 100)}"` : ""}`,
        type: "INFO",
      };
    },
    renderEmail: (event, deepLink) => {
      const dealTitle = event.payload?.dealTitle || event.payload?.dealName || "Deal";
      const actor = event.actor?.name || event.payload?.actorName || "A team member";
      const subject = `New note added to deal ${dealTitle}`;
      const text = `${actor} added a note to deal "${dealTitle}":\n\n${event.payload?.note || "(No content)"}`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderPush: (event, deepLink) => ({
      title: `New note added to deal ${event.payload?.dealTitle || event.payload?.dealName || "Deal"}`,
      body: `${event.actor?.name || event.payload?.actorName || "A team member"} added a note.`,
      deepLink: deepLink || (event.aggregateId ? `/crm/deals/${event.aggregateId}` : undefined),
    }),
  },
];

