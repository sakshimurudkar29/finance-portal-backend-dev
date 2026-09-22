import { NotificationTemplateDefinition } from "../templateTypes";
import { buildStandardEmailHtml } from "../templateHelpers";

export const marketingTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "MARKETING.CAMPAIGN_LAUNCHED",
    renderInApp: (event) => ({
      title: `Campaign Launched: ${event.payload?.name || "Campaign"}`,
      message: `Campaign "${event.payload?.name || "A campaign"}" has been launched successfully.`,
      type: "SUCCESS",
    }),
    renderEmail: (event, deepLink) => {
      const name = event.payload?.name || "Campaign";
      const subject = `Campaign Launched: ${name}`;
      const text = `Campaign "${name}" has been launched. Channel: ${event.payload?.channel || "N/A"}. Budget: $${event.payload?.budget || 0}.`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `Marketing Update: Campaign "${event.payload?.name || "Campaign"}" has been launched.`,
    }),
    renderPush: (event, deepLink) => ({
      title: `Campaign Launched: ${event.payload?.name || "Campaign"}`,
      body: `Campaign "${event.payload?.name || "A campaign"}" has been launched.`,
      deepLink: deepLink || "/marketing",
    }),
  },
  {
    eventType: "MARKETING.CAMPAIGN_COMPLETED",
    renderInApp: (event) => ({
      title: `Campaign Completed: ${event.payload?.name || "Campaign"}`,
      message: `Campaign "${event.payload?.name || "A campaign"}" has completed.`,
      type: "INFO",
    }),
    renderEmail: (event, deepLink) => {
      const name = event.payload?.name || "Campaign";
      const subject = `Campaign Completed: ${name}`;
      const text = `Campaign "${name}" has finished its run. Review performance metrics on the marketing dashboard.`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `Marketing Update: Campaign "${event.payload?.name || "Campaign"}" has completed.`,
    }),
    renderPush: (event, deepLink) => ({
      title: `Campaign Completed: ${event.payload?.name || "Campaign"}`,
      body: `Campaign "${event.payload?.name || "A campaign"}" has completed.`,
      deepLink: deepLink || "/marketing",
    }),
  },
];
