import { NotificationTemplateDefinition } from "../templateTypes";
import { getActorName } from "../templateHelpers";

export const communicationTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
    renderInApp: (event) => {
      const actorName = getActorName(event);
      return {
        title: `WhatsApp message from ${actorName}`,
        message: event.payload?.messagePreview || "New message received",
        type: "INFO",
      };
    },
  },
  {
    eventType: "COMMUNICATION.EMAIL_RECEIVED",
    renderInApp: (event) => {
      const actorName = getActorName(event);
      const sender =
        event.payload?.senderName ||
        event.payload?.fromAddress ||
        (event.actor?.name ? actorName : "Someone");
      return {
        title: `New email from ${sender}`,
        message:
          event.payload?.subjectPreview ||
          event.payload?.messagePreview ||
          "New email received",
        type: "INFO",
      };
    },
  },
  {
    eventType: "COMMUNICATION.CALL_MISSED",
    renderInApp: (event) => {
      const caller =
        event.payload?.callerName ||
        event.payload?.caller ||
        (event.actor?.name ? getActorName(event) : "Someone");
      return {
        title: "Missed call",
        message: `Missed call from ${caller}`,
        type: "WARNING",
      };
    },
  },
];
