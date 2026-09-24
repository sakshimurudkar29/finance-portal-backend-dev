import { NotificationTemplateDefinition } from "../templateTypes";

export const systemTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "SYSTEM.ALERT",
    renderInApp: (event) => ({
      title: event.payload?.title || "System Alert",
      message: event.payload?.message || "A system alert was triggered.",
      type: "ERROR",
    }),
  },
  {
    eventType: "SYSTEM.ANNOUNCEMENT",
    renderInApp: (event) => ({
      title: event.payload?.title || "System Announcement",
      message: event.payload?.message || "A new announcement is available.",
      type: "INFO",
    }),
  },
];
