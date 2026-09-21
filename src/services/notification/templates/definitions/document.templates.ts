import { NotificationTemplateDefinition } from "../templateTypes";
import { buildStandardEmailHtml } from "../templateHelpers";

export const documentTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "FILE.PROCESSED",
    renderInApp: (event) => ({
      title: `File Processing Completed: ${event.payload?.fileName || "File"}`,
      message: `File "${event.payload?.fileName || "File"}" has been processed successfully. ${event.payload?.rowsIngested ?? event.payload?.rowsTotal ?? 0} rows ingested.`,
      type: "SUCCESS",
    }),
    renderEmail: (event, deepLink) => {
      const fileName = event.payload?.fileName || "File";
      const subject = `File Processing Completed: ${fileName}`;
      const text = `Your file "${fileName}" has finished processing successfully. Rows total: ${event.payload?.rowsTotal || 0}, ingested: ${event.payload?.rowsIngested || 0}, leads created: ${event.payload?.leadsCreated || 0}.`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `File Processing Complete: "${event.payload?.fileName || "File"}" has finished processing successfully.`,
    }),
    renderPush: (event, deepLink) => ({
      title: `File Processing Completed: ${event.payload?.fileName || "File"}`,
      body: `File "${event.payload?.fileName || "File"}" has finished processing.`,
      deepLink: deepLink || "/documents",
    }),
  },
  {
    eventType: "FILE.FAILED",
    renderInApp: (event) => ({
      title: `File Processing Failed: ${event.payload?.fileName || "File"}`,
      message: `Processing failed for "${event.payload?.fileName || "File"}": ${event.payload?.errorMessage || "An error occurred during processing."}`,
      type: "ERROR",
    }),
    renderEmail: (event, deepLink) => {
      const fileName = event.payload?.fileName || "File";
      const subject = `File Processing Failed: ${fileName}`;
      const text = `Unfortunately, processing failed for file "${fileName}". Reason: ${event.payload?.errorMessage || "An unexpected error occurred."}`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `File Processing Alert: Processing failed for "${event.payload?.fileName || "File"}".`,
    }),
    renderPush: (event, deepLink) => ({
      title: `File Processing Failed: ${event.payload?.fileName || "File"}`,
      body: `Processing failed for "${event.payload?.fileName || "File"}".`,
      deepLink: deepLink || "/documents",
    }),
  },
];
