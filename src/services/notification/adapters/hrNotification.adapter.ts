import crypto from "crypto";
import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";
import { ingestNotificationEvent, IngestionResponse } from "../eventIngestion.service";
import { logger } from "../../../shared/logger";

export interface LeaveAppliedInput {
  organizationId: string;
  leaveId: string;
  employeeId: string;
  employeeName?: string;
  leaveType: string;
  startDate: string | Date;
  endDate: string | Date;
  reason?: string;
  actorId?: string;
  timestamp?: Date;
}

export interface LeaveDecisionInput {
  organizationId: string;
  leaveId: string;
  employeeId: string;
  employeeUserId: string;
  decision: "APPROVED" | "REJECTED";
  decidedById?: string;
  leaveType?: string;
  reason?: string;
  actorId?: string;
  timestamp?: Date;
}

export interface PayslipGeneratedInput {
  organizationId: string;
  payslipId: string;
  employeeId: string;
  employeeUserId: string;
  month: number;
  year: number;
  netSalary: number;
  actorId?: string;
  timestamp?: Date;
}

export class HrNotificationAdapter {
  /**
   * Adapts a leave application event into a notification event.
   * Recipients are workspace Admins and HR Managers.
   */
  public static async notifyLeaveApplied(
    input: LeaveAppliedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      leaveId,
      employeeId,
      employeeName,
      leaveType,
      startDate,
      endDate,
      reason,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "HR.LEAVE_APPLIED",
      aggregateType: "HR",
      aggregateId: leaveId,
      idempotencyKey: `${organizationId}:leave_applied:${leaveId}`,
      actor: actorId ? { id: actorId, name: employeeName } : undefined,
      payload: {
        leaveId,
        employeeId,
        employeeName: employeeName || "Employee",
        leaveType,
        startDate: startDate instanceof Date ? startDate.toISOString() : startDate,
        endDate: endDate instanceof Date ? endDate.toISOString() : endDate,
        reason,
        title: "New leave request",
        message: `${employeeName || "An employee"} applied for ${leaveType} leave`,
      },
      priority: "normal",
      targetRecipients: {
        roles: ["ADMIN", "HR_MANAGER"],
      },
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, leaveId, organizationId }, "Failed to ingest HR Leave Applied notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts a leave approval event.
   * Recipient is the employee who submitted the leave request.
   */
  public static async notifyLeaveApproved(
    input: Omit<LeaveDecisionInput, "decision">
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      leaveId,
      employeeId,
      employeeUserId,
      decidedById,
      leaveType,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "HR.LEAVE_APPROVED",
      aggregateType: "HR",
      aggregateId: leaveId,
      idempotencyKey: `${organizationId}:leave_approved:${leaveId}`,
      actor: (actorId || decidedById) ? { id: actorId || decidedById } : undefined,
      payload: {
        leaveId,
        employeeId,
        employeeUserId,
        recipientId: employeeUserId,
        decidedById,
        leaveType,
        title: "Leave request approved",
        message: `Your ${leaveType || ""} leave request has been approved`,
      },
      priority: "normal",
      targetRecipients: {
        userIds: [employeeUserId],
      },
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, leaveId, organizationId }, "Failed to ingest HR Leave Approved notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts a leave rejection event.
   * Recipient is the employee who submitted the leave request.
   */
  public static async notifyLeaveRejected(
    input: Omit<LeaveDecisionInput, "decision">
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      leaveId,
      employeeId,
      employeeUserId,
      decidedById,
      leaveType,
      reason,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "HR.LEAVE_REJECTED",
      aggregateType: "HR",
      aggregateId: leaveId,
      idempotencyKey: `${organizationId}:leave_rejected:${leaveId}`,
      actor: (actorId || decidedById) ? { id: actorId || decidedById } : undefined,
      payload: {
        leaveId,
        employeeId,
        employeeUserId,
        recipientId: employeeUserId,
        decidedById,
        leaveType,
        reason,
        title: "Leave request rejected",
        message: `Your ${leaveType || ""} leave request was rejected${reason ? `: ${reason}` : ""}`,
      },
      priority: "normal",
      targetRecipients: {
        userIds: [employeeUserId],
      },
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, leaveId, organizationId }, "Failed to ingest HR Leave Rejected notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts a payslip generation event.
   * Recipient is the employee's userId.
   */
  public static async notifyPayslipGenerated(
    input: PayslipGeneratedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      payslipId,
      employeeId,
      employeeUserId,
      month,
      year,
      netSalary,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "HR.PAYSLIP_GENERATED",
      aggregateType: "HR",
      aggregateId: payslipId,
      idempotencyKey: `${organizationId}:payslip_generated:${payslipId}`,
      actor: actorId ? { id: actorId } : undefined,
      payload: {
        payslipId,
        employeeId,
        employeeUserId,
        recipientId: employeeUserId,
        month,
        year,
        netSalary,
        title: "Payslip ready",
        message: `Your payslip for ${month}/${year} has been generated (Net Salary: ${netSalary})`,
      },
      priority: "normal",
      targetRecipients: {
        userIds: [employeeUserId],
      },
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, payslipId, organizationId }, "Failed to ingest HR Payslip Generated notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }
}
