import { prisma } from "../../../lib/prisma";
import { logger } from "../../../shared/logger";

export interface SourceContextInput {
  organizationId?: string;
  aggregateType?: string;
  aggregateId?: string;
  eventType?: string;
  payload?: any;
}

export interface SourceValidationResult {
  isValid: boolean;
  reason?: string;
}

/**
 * Validates whether the source entity behind a notification event currently exists,
 * matches the tenant organization, and remains relevant/active.
 *
 * Enforces entity-specific rules:
 * - TASK: Exists in tenant org; if DONE, suppresses stale overdue/due_soon alerts.
 * - FOLLOW_UP: Exists in tenant org; if COMPLETED, suppresses overdue/scheduled alerts.
 * - MEETING: Exists in tenant org; if endTime has passed, suppresses scheduling/reminder alerts.
 * - PROJECT (Milestone): Milestone exists, parent project exists and matches tenant org.
 * - DEAL: Exists in tenant org; if LOST/DEAD, suppresses stage changes or won alerts.
 */
export async function validateNotificationSourceContext(
  input: SourceContextInput
): Promise<SourceValidationResult> {
  const { organizationId, aggregateType, aggregateId, eventType } = input;

  if (!aggregateType || !aggregateId || !organizationId) {
    // If aggregate identifiers are missing, cannot validate -> allow default flow
    return { isValid: true };
  }

  const normalizedType = (eventType || "").toUpperCase();
  const normalizedAggregate = (aggregateType || "").toUpperCase();

  try {
    // -------------------------------------------------------------------------
    // 1. TASK VALIDATION
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "TASK") {
      const task = await (prisma as any).task.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true, status: true, dueDate: true },
      });

      if (!task) {
        return {
          isValid: false,
          reason: `Source Task (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      // If task is already DONE, suppress stale overdue and reminder alerts
      if (task.status === "DONE") {
        if (
          normalizedType === "TASK.OVERDUE" ||
          normalizedType === "TASK.DUE_SOON" ||
          normalizedType.includes("REMINDER")
        ) {
          return {
            isValid: false,
            reason: `Source Task (${aggregateId}) is already marked DONE`,
          };
        }
      }

      // If dueDate was extended into the future, suppress stale overdue alert
      if (
        normalizedType === "TASK.OVERDUE" &&
        task.dueDate &&
        new Date(task.dueDate).getTime() > Date.now()
      ) {
        return {
          isValid: false,
          reason: `Source Task (${aggregateId}) dueDate has been extended into the future`,
        };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 2. FOLLOW-UP VALIDATION (LeadFollowUp)
    // -------------------------------------------------------------------------
    if (
      normalizedAggregate === "FOLLOW_UP" ||
      normalizedAggregate === "LEAD_FOLLOWUP" ||
      normalizedType.startsWith("FOLLOW_UP.") ||
      normalizedType.startsWith("LEAD_FOLLOWUP.")
    ) {
      const followUp = await (prisma as any).leadFollowUp.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true, status: true, nextFollowUpAt: true },
      });

      if (!followUp) {
        return {
          isValid: false,
          reason: `Source LeadFollowUp (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      // If follow-up is already COMPLETED, suppress overdue or scheduled reminders
      if (followUp.status === "COMPLETED") {
        if (
          normalizedType.includes("OVERDUE") ||
          normalizedType.includes("SCHEDULED") ||
          normalizedType.includes("REMINDER")
        ) {
          return {
            isValid: false,
            reason: `Source LeadFollowUp (${aggregateId}) is already COMPLETED`,
          };
        }
      }

      // If nextFollowUpAt was rescheduled into future, suppress stale overdue
      if (
        normalizedType.includes("OVERDUE") &&
        followUp.nextFollowUpAt &&
        new Date(followUp.nextFollowUpAt).getTime() > Date.now()
      ) {
        return {
          isValid: false,
          reason: `Source LeadFollowUp (${aggregateId}) nextFollowUpAt has been rescheduled into the future`,
        };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 3. MEETING VALIDATION
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "MEETING") {
      const meeting = await (prisma as any).meeting.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true, startTime: true, endTime: true },
      });

      if (!meeting) {
        return {
          isValid: false,
          reason: `Source Meeting (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      // For scheduling and reminder events, verify meeting has not already ended in the past
      if (
        (normalizedType === "MEETING.SCHEDULED" || normalizedType.includes("REMINDER")) &&
        meeting.endTime &&
        new Date(meeting.endTime).getTime() < Date.now()
      ) {
        return {
          isValid: false,
          reason: `Source Meeting (${aggregateId}) has already ended`,
        };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 4. PROJECT MILESTONE VALIDATION
    // -------------------------------------------------------------------------
    if (
      normalizedType.includes("MILESTONE") ||
      normalizedAggregate === "PROJECT_MILESTONE"
    ) {
      // In Prisma schema, ProjectMilestone belongs to Project (which has organizationId)
      const milestone = await (prisma as any).projectMilestone.findUnique({
        where: { id: aggregateId },
        include: {
          project: {
            select: { id: true, organizationId: true },
          },
        },
      });

      if (!milestone) {
        return {
          isValid: false,
          reason: `Source ProjectMilestone (${aggregateId}) does not exist`,
        };
      }

      if (!milestone.project) {
        return {
          isValid: false,
          reason: `Parent Project for milestone (${aggregateId}) does not exist`,
        };
      }

      if (milestone.project.organizationId !== organizationId) {
        return {
          isValid: false,
          reason: `Parent Project organization mismatch for milestone (${aggregateId})`,
        };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 5. DEAL VALIDATION
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "DEAL") {
      const deal = await (prisma as any).deal.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true, stage: true },
      });

      if (!deal) {
        return {
          isValid: false,
          reason: `Source Deal (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      // If deal is currently marked LOST or DEAD, suppress stage changes and won alerts,
      // but do NOT suppress DEAL.LOST itself
      if (deal.stage === "LOST" || deal.stage === "DEAD") {
        if (normalizedType === "DEAL.WON" || normalizedType === "DEAL.STAGE_CHANGED") {
          return {
            isValid: false,
            reason: `Source Deal (${aggregateId}) is currently in stage ${deal.stage}`,
          };
        }
      }

      if (normalizedType === "DEAL.NOTE_ADDED") {
        const noteId = input.payload?.noteId;
        if (noteId) {
          const note = await (prisma as any).dealNote.findFirst({
            where: { id: noteId, dealId: aggregateId },
            select: { id: true },
          });
          if (!note) {
            return {
              isValid: false,
              reason: `Source DealNote (${noteId}) does not exist on Deal (${aggregateId})`,
            };
          }
        }
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 6. COMMUNICATION VALIDATION (WhatsApp, Email, Call)
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "COMMUNICATION") {
      if (normalizedType.includes("WHATSAPP")) {
        if (!(prisma as any).whatsAppMessage?.findUnique && !(prisma as any).whatsAppConversation?.findFirst) {
          return { isValid: true };
        }
        const msg = (prisma as any).whatsAppMessage?.findUnique
          ? await (prisma as any).whatsAppMessage.findUnique({
              where: { id: aggregateId },
              include: { conversation: { select: { organizationId: true } } },
            })
          : null;
        if (msg) {
          if (msg.conversation?.organizationId !== organizationId) {
            return {
              isValid: false,
              reason: `WhatsApp message (${aggregateId}) belongs to another organization`,
            };
          }
          return { isValid: true };
        }
        const conv = (prisma as any).whatsAppConversation?.findFirst
          ? await (prisma as any).whatsAppConversation.findFirst({
              where: { id: aggregateId, organizationId },
              select: { id: true },
            })
          : null;
        if (!conv) {
          return {
            isValid: false,
            reason: `WhatsApp entity (${aggregateId}) not found in organization`,
          };
        }
        return { isValid: true };
      }

      if (normalizedType.includes("EMAIL")) {
        if (!(prisma as any).email?.findFirst) {
          return { isValid: true };
        }
        const email = await (prisma as any).email.findFirst({
          where: { id: aggregateId, organizationId },
          select: { id: true },
        });
        if (!email) {
          return {
            isValid: false,
            reason: `Email entity (${aggregateId}) not found in organization`,
          };
        }
        return { isValid: true };
      }

      if (normalizedType.includes("CALL")) {
        if (!(prisma as any).call?.findFirst) {
          return { isValid: true };
        }
        const call = await (prisma as any).call.findFirst({
          where: { id: aggregateId, organizationId },
          select: { id: true },
        });
        if (!call) {
          return {
            isValid: false,
            reason: `Call entity (${aggregateId}) not found in organization`,
          };
        }
        return { isValid: true };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 7. PAYMENT VALIDATION
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "PAYMENT") {
      if (!(prisma as any).payment?.findUnique) {
        return { isValid: true };
      }
      const payment = await (prisma as any).payment.findUnique({
        where: { id: aggregateId },
        include: {
          invoice: { select: { organizationId: true } },
        },
      });

      if (!payment) {
        return {
          isValid: false,
          reason: `Payment (${aggregateId}) does not exist`,
        };
      }

      if (payment.invoice?.organizationId !== organizationId) {
        return {
          isValid: false,
          reason: `Payment (${aggregateId}) invoice belongs to another organization`,
        };
      }

      // PAYMENT.FAILED should be suppressed if payment is now PAID
      if (normalizedType === "PAYMENT.FAILED" && payment.status === "PAID") {
        return {
          isValid: false,
          reason: `Payment (${aggregateId}) is currently marked PAID`,
        };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 8. INVOICE VALIDATION
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "INVOICE") {
      if (!(prisma as any).invoice?.findFirst) {
        return { isValid: true };
      }
      const invoice = await (prisma as any).invoice.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true, status: true },
      });

      if (!invoice) {
        return {
          isValid: false,
          reason: `Invoice (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      // INVOICE.OVERDUE should be suppressed if invoice is PAID or CANCELLED
      if (normalizedType === "INVOICE.OVERDUE") {
        if (invoice.status === "PAID" || invoice.status === "CANCELLED") {
          return {
            isValid: false,
            reason: `Invoice (${aggregateId}) is currently ${invoice.status}`,
          };
        }
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 9. HR VALIDATION (LeaveRequest, Payslip)
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "HR") {
      if (normalizedType.includes("LEAVE")) {
        if (!(prisma as any).leaveRequest?.findUnique) {
          return { isValid: true };
        }
        const leave = await (prisma as any).leaveRequest.findUnique({
          where: { id: aggregateId },
          include: {
            employee: { select: { organizationId: true } },
          },
        });

        if (!leave) {
          return {
            isValid: false,
            reason: `LeaveRequest (${aggregateId}) does not exist`,
          };
        }

        if (leave.employee?.organizationId !== organizationId) {
          return {
            isValid: false,
            reason: `LeaveRequest (${aggregateId}) employee belongs to another organization`,
          };
        }

        return { isValid: true };
      }

      if (normalizedType.includes("PAYSLIP")) {
        if (!(prisma as any).payslip?.findUnique) {
          return { isValid: true };
        }
        const payslip = await (prisma as any).payslip.findUnique({
          where: { id: aggregateId },
          include: {
            employee: { select: { organizationId: true } },
          },
        });

        if (!payslip) {
          return {
            isValid: false,
            reason: `Payslip (${aggregateId}) does not exist`,
          };
        }

        if (payslip.employee?.organizationId !== organizationId) {
          return {
            isValid: false,
            reason: `Payslip (${aggregateId}) employee belongs to another organization`,
          };
        }

        return { isValid: true };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 10. MARKETING VALIDATION (Campaign)
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "MARKETING" || normalizedType.startsWith("MARKETING.")) {
      const campaign = await (prisma as any).campaign.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true, status: true },
      });

      if (!campaign) {
        return {
          isValid: false,
          reason: `Source Campaign (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      // For CAMPAIGN_LAUNCHED, suppress if current status is no longer ACTIVE
      if (normalizedType === "MARKETING.CAMPAIGN_LAUNCHED" && campaign.status !== "ACTIVE") {
        return {
          isValid: false,
          reason: `Source Campaign (${aggregateId}) status is not ACTIVE (current: ${campaign.status})`,
        };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 11. DOCUMENT / FILE VALIDATION (FileUpload)
    // -------------------------------------------------------------------------
    if (
      normalizedAggregate === "DOCUMENT" ||
      normalizedType.startsWith("FILE.") ||
      normalizedType.startsWith("DOCUMENT.")
    ) {
      const fileUpload = await (prisma as any).fileUpload.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true, status: true },
      });

      if (!fileUpload) {
        return {
          isValid: false,
          reason: `Source FileUpload (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      // For FILE.PROCESSED, suppress if current status is FAILED
      if (normalizedType === "FILE.PROCESSED" && fileUpload.status === "FAILED") {
        return {
          isValid: false,
          reason: `Source FileUpload (${aggregateId}) status is FAILED`,
        };
      }

      return { isValid: true };
    }

    // -------------------------------------------------------------------------
    // 12. LEAD VALIDATION (Lead & LeadNote)
    // -------------------------------------------------------------------------
    if (normalizedAggregate === "LEAD" || normalizedType.startsWith("LEAD.")) {
      const lead = await (prisma as any).lead.findFirst({
        where: { id: aggregateId, organizationId },
        select: { id: true },
      });

      if (!lead) {
        return {
          isValid: false,
          reason: `Source Lead (${aggregateId}) does not exist or does not belong to organization`,
        };
      }

      if (normalizedType === "LEAD.NOTE_ADDED") {
        const noteId = input.payload?.noteId;
        if (noteId) {
          const note = await (prisma as any).leadNote.findFirst({
            where: { id: noteId, leadId: aggregateId },
            select: { id: true },
          });
          if (!note) {
            return {
              isValid: false,
              reason: `Source LeadNote (${noteId}) does not exist on Lead (${aggregateId})`,
            };
          }
        }
      }

      return { isValid: true };
    }

    // Default: If no specific entity rule applies, treat as valid
    return { isValid: true };
  } catch (err: any) {
    logger.warn(
      { err: err?.message, aggregateType, aggregateId, organizationId },
      "Error executing source context validation; failing safe"
    );
    return {
      isValid: false,
      reason: `Validation error: ${err?.message || "Failed to query source entity"}`,
    };
  }
}
