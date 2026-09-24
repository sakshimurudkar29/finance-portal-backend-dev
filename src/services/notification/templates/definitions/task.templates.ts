import { NotificationTemplateDefinition } from "../templateTypes";
import { getActorName } from "../templateHelpers";

export const taskTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "TASK.CREATED",
    renderInApp: (event) => ({
      title: "New task created",
      message: `Task "${event.payload?.taskTitle || event.payload?.title || "Untitled"}" was created`,
      type: "INFO",
    }),
  },
  {
    eventType: "TASK.ASSIGNED",
    renderInApp: (event) => {
      const actorName = getActorName(event);
      return {
        title: "New task assigned",
        message: `${actorName} assigned you task: ${event.payload?.taskTitle || "Untitled"}`,
        type: "INFO",
      };
    },
  },
  {
    eventType: "TASK.DUE_SOON",
    renderInApp: (event) => ({
      title: "Task due soon",
      message: `Task "${event.payload?.taskTitle || event.payload?.title || "Untitled"}" is due soon`,
      type: "WARNING",
    }),
  },
  {
    eventType: "TASK.OVERDUE",
    renderInApp: (event) => ({
      title: "Task is overdue",
      message: `Task ${event.payload?.taskTitle || ""} has passed its due date`,
      type: "WARNING",
    }),
  },
  {
    eventType: "TASK.COMPLETED",
    renderInApp: (event) => ({
      title: event.payload?.title || "Task completed",
      message:
        event.payload?.message ||
        `Task "${event.payload?.taskTitle || "Untitled"}" has been completed.`,
      type: "SUCCESS",
    }),
  },
];
