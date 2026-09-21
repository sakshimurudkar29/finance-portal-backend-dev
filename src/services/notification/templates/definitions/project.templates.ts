import { NotificationTemplateDefinition } from "../templateTypes";

export const projectTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "PROJECT.MILESTONE_CREATED",
    renderInApp: (event) => ({
      title: event.payload?.title || "Milestone created",
      message:
        event.payload?.message ||
        `New milestone "${event.payload?.milestoneTitle || "Untitled"}" created.`,
      type: "INFO",
    }),
  },
];
