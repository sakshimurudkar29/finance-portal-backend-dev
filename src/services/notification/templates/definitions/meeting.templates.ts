import { NotificationTemplateDefinition } from "../templateTypes";

export const meetingTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "MEETING.SCHEDULED",
    renderInApp: (event) => ({
      title: event.payload?.title || "Meeting scheduled",
      message:
        event.payload?.message ||
        `Meeting "${event.payload?.meetingTitle || "Untitled"}" has been scheduled.`,
      type: "INFO",
    }),
  },
];
