import { NotificationTemplateDefinition } from "../templateTypes";
import { buildStandardEmailHtml } from "../templateHelpers";

export const hrTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "HR.LEAVE_APPLIED",
    renderInApp: (event) => ({
      title: "New leave request",
      message: `${event.payload?.employeeName || "An employee"} applied for ${event.payload?.leaveType || "a"} leave`,
      type: "INFO",
    }),
    renderEmail: (event, deepLink) => {
      const emp = event.payload?.employeeName || "An employee";
      const type = event.payload?.leaveType || "a";
      const subject = `New Leave Request: ${emp} (${type} leave)`;
      const text = `${emp} has submitted a leave application for ${type} leave. Dates: ${event.payload?.startDate || ""} to ${event.payload?.endDate || ""}. Reason: ${event.payload?.reason || "N/A"}.`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `HR Update: ${event.payload?.employeeName || "An employee"} applied for ${event.payload?.leaveType || ""} leave.`,
    }),
    renderPush: (event, deepLink) => ({
      title: "New leave request",
      body: `${event.payload?.employeeName || "An employee"} applied for ${event.payload?.leaveType || "a"} leave`,
      deepLink: deepLink || undefined,
    }),
  },
  {
    eventType: "HR.LEAVE_APPROVED",
    renderInApp: (event) => ({
      title: "Leave request approved",
      message: `Your ${event.payload?.leaveType || ""} leave request has been approved`,
      type: "SUCCESS",
    }),
    renderEmail: (event, deepLink) => {
      const type = event.payload?.leaveType || "";
      const subject = `Leave Request Approved: ${type} leave`;
      const text = `Good news! Your request for ${type} leave has been approved.`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `HR Update: Your ${event.payload?.leaveType || ""} leave request has been approved.`,
    }),
    renderPush: (event, deepLink) => ({
      title: "Leave request approved",
      body: `Your ${event.payload?.leaveType || ""} leave request has been approved`,
      deepLink: deepLink || undefined,
    }),
  },
  {
    eventType: "HR.LEAVE_REJECTED",
    renderInApp: (event) => ({
      title: "Leave request rejected",
      message: `Your ${event.payload?.leaveType || ""} leave request was rejected${event.payload?.reason ? `: ${event.payload.reason}` : ""}`,
      type: "WARNING",
    }),
    renderEmail: (event, deepLink) => {
      const type = event.payload?.leaveType || "";
      const reason = event.payload?.reason ? ` Reason: ${event.payload.reason}` : "";
      const subject = `Leave Request Rejected: ${type} leave`;
      const text = `Your request for ${type} leave was rejected.${reason}`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `HR Update: Your ${event.payload?.leaveType || ""} leave request was rejected.`,
    }),
    renderPush: (event, deepLink) => ({
      title: "Leave request rejected",
      body: `Your ${event.payload?.leaveType || ""} leave request was rejected`,
      deepLink: deepLink || undefined,
    }),
  },
  {
    eventType: "HR.PAYSLIP_GENERATED",
    renderInApp: (event) => ({
      title: "Payslip ready",
      message: `Your payslip for ${event.payload?.month || ""}/${event.payload?.year || ""} has been generated`,
      type: "INFO",
    }),
    renderEmail: (event, deepLink) => {
      const monthYear = `${event.payload?.month || ""}/${event.payload?.year || ""}`;
      const subject = `Payslip Generated for ${monthYear}`;
      const text = `Your payslip for ${monthYear} is now available. Net Salary: ${event.payload?.netSalary || 0}.`;
      return {
        subject,
        text,
        html: buildStandardEmailHtml(subject, text, deepLink),
      };
    },
    renderWhatsApp: (event) => ({
      text: `HR Update: Your payslip for ${event.payload?.month || ""}/${event.payload?.year || ""} is now available.`,
    }),
    renderPush: (event, deepLink) => ({
      title: "Payslip ready",
      body: `Your payslip for ${event.payload?.month || ""}/${event.payload?.year || ""} has been generated`,
      deepLink: deepLink || undefined,
    }),
  },
];
