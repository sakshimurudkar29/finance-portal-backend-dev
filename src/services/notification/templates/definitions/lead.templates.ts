import { NotificationTemplateDefinition } from "../templateTypes";
import { getActorName, buildStandardEmailHtml } from "../templateHelpers";

export const leadTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "LEAD.CREATED",
    renderInApp: (event) => ({
      title: "New lead created",
      message: `${event.payload?.leadName || "A lead"} was created`,
      type: "INFO",
    }),
  },
  {
    eventType: "LEAD.ASSIGNED",
    renderInApp: (event) => {
      const actorName = getActorName(event);
      return {
        title: "Lead assigned to you",
        message: `${actorName} assigned you lead: ${event.payload?.leadName || "New lead"}`,
        type: "INFO",
      };
    },
  },
  {
    eventType: "LEAD.STAGE_CHANGED",
    renderInApp: (event) => ({
      title: "Lead stage updated",
      message: `Lead "${event.payload?.leadName || "A lead"}" moved to stage ${event.payload?.newStage || event.payload?.stage || "new stage"}`,
      type: "INFO",
    }),
  },
  {
    eventType: "LEAD.STATUS_UPDATED",
    renderInApp: (event) => ({
      title: "Lead status updated",
      message: `Lead "${event.payload?.leadName || "A lead"}" status changed to ${event.payload?.status || "updated"}`,
      type: "INFO",
    }),
  },
  {
    eventType: "LEAD.CONVERTED",
    renderInApp: (event) => ({
      title: "Lead converted",
      message: `Lead ${event.payload?.leadName || ""} was successfully converted`,
      type: "SUCCESS",
    }),
  },
  {
    eventType: "LEAD.SLA_BREACHED",
    renderInApp: (event) => ({
      title: "Lead SLA breached",
      message: `Response SLA breached for lead "${event.payload?.leadName || "Lead"}"`,
      type: "WARNING",
    }),
  },
  {
    eventType: "LEAD.NOTE_ADDED",
    renderInApp: (event) => {
      const leadName = event.payload?.leadName || "Lead";
      const actor = event.actor?.name || event.payload?.actorName || "A team member";
      return {
        title: `New note added to lead ${leadName}`,
        message: `${actor} added a note to lead "${leadName}": ${event.payload?.note ? `"${event.payload.note.slice(0, 100)}"` : ""}`,
        type: "INFO",
      };
    },
    renderEmail: (event, deepLink) => {
      const leadName = event.payload?.leadName || "Lead";
      const actor = event.actor?.name || event.payload?.actorName || "A team member";
      const subject = `New note added to lead ${leadName}`;
      const text = `${actor} added a note to lead "${leadName}":\n\n${event.payload?.note || "(No content)"}`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderPush: (event, deepLink) => ({
      title: `New note added to lead ${event.payload?.leadName || "Lead"}`,
      body: `${event.actor?.name || event.payload?.actorName || "A team member"} added a note.`,
      deepLink: deepLink || (event.aggregateId ? `/crm/leads/${event.aggregateId}` : undefined),
    }),
  },
];

