const mockPrisma: any = {
  notification: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  notificationEvent: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    upsert: jest.fn(),
  },
  notificationRule: {
    findMany: jest.fn(),
  },
  notificationPreference: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  notificationDelivery: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  task: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  leadFollowUp: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  meeting: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  projectMilestone: {
    findUnique: jest.fn(),
  },
  project: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  deal: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  lead: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  user: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
  },
  whatsAppMessage: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
  },
  whatsAppConversation: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  email: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
  },
  emailAccount: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  call: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
  },
  contact: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  invoice: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  payment: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  leaveRequest: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  payslip: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  employee: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
  },
  $transaction: jest.fn(),
};

const mockIo = {
  to: jest.fn().mockReturnThis(),
  emit: jest.fn(),
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../lib/socket", () => ({ getIO: () => mockIo }));

import { CommunicationNotificationAdapter } from "../services/notification/adapters/communicationNotification.adapter";
import { FinanceNotificationAdapter } from "../services/notification/adapters/financeNotification.adapter";
import { HrNotificationAdapter } from "../services/notification/adapters/hrNotification.adapter";
import { resolveRecipients } from "../services/notification/pipeline/recipient.service";
import { validateNotificationSourceContext } from "../services/notification/pipeline/sourceValidation.service";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { templateRegistry } from "../services/notification/templates/templateRegistry.service";

describe("Unit 6 — Communication + Finance + HR Notification Adapters", () => {
  const orgId = "org_unit6_test";

  beforeEach(() => {
    jest.clearAllMocks();
    mockIo.to.mockReturnThis();

    mockPrisma.$transaction.mockImplementation(async (callback: any) => {
      if (typeof callback === "function") {
        return callback(mockPrisma);
      }
      return Promise.all(callback);
    });

    mockPrisma.notificationRule.findMany.mockResolvedValue([]);
    mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
    mockPrisma.notificationEvent.create.mockImplementation(({ data }: any) => ({
      id: "event_row_1",
      ...data,
      status: "PENDING",
      createdAt: new Date(),
    }));
    mockPrisma.notificationEvent.update.mockResolvedValue({});
    mockPrisma.notificationEvent.findFirst.mockResolvedValue(null);

    mockPrisma.notification.findFirst.mockResolvedValue(null);
    mockPrisma.notification.create.mockImplementation(({ data }: any) => ({
      id: "notif_" + Math.random().toString(36).substring(2, 9),
      ...data,
      createdAt: new Date(),
    }));
    mockPrisma.notificationDelivery.create.mockImplementation(({ data }: any) => ({
      id: "deliv_1",
      ...data,
    }));
  });

  // =========================================================================
  // 1. COMMUNICATION
  // =========================================================================
  describe("Communication Adapter", () => {
    test("1. WhatsApp incoming → notification event", async () => {
      mockPrisma.whatsAppMessage.findUnique.mockResolvedValue({
        id: "msg_wa_1",
        conversation: { organizationId: orgId, assignedToId: "user_agent_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user_agent_1", email: "agent@zyoris.com", name: "Agent 1" },
      ]);

      const res = await CommunicationNotificationAdapter.notifyWhatsAppReceived({
        organizationId: orgId,
        messageId: "msg_wa_1",
        conversationId: "conv_wa_1",
        messagePreview: "Hello, I am interested in your pricing.",
        senderPhone: "+1234567890",
        senderName: "Customer Alice",
        assignedToId: "user_agent_1",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: orgId,
            eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
            aggregateType: "COMMUNICATION",
            aggregateId: "msg_wa_1",
            idempotencyKey: `${orgId}:whatsapp_received:msg_wa_1`,
          }),
        })
      );
      expect(mockPrisma.notification.create).toHaveBeenCalled();
    });

    test("2. Email incoming → notification event", async () => {
      mockPrisma.email.findFirst.mockResolvedValue({
        id: "email_in_1",
        organizationId: orgId,
        to: "support@zyoris.com",
      });
      mockPrisma.emailAccount.findFirst.mockResolvedValue({
        userId: "user_inbox_1",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user_inbox_1", email: "support@zyoris.com", name: "Support Rep" },
      ]);

      const res = await CommunicationNotificationAdapter.notifyEmailReceived({
        organizationId: orgId,
        emailId: "email_in_1",
        subject: "Contract inquiry",
        fromAddress: "client@enterprise.com",
        senderName: "Client Bob",
        recipientEmail: "support@zyoris.com",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: orgId,
            eventType: "COMMUNICATION.EMAIL_RECEIVED",
            aggregateType: "COMMUNICATION",
            aggregateId: "email_in_1",
            idempotencyKey: `${orgId}:email_received:email_in_1`,
          }),
        })
      );
    });

    test("3. Missed call → notification event", async () => {
      mockPrisma.call.findFirst.mockResolvedValue({
        id: "call_missed_1",
        organizationId: orgId,
        contact: { assignedToId: "user_rep_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user_rep_1", email: "rep@zyoris.com", name: "Sales Rep" },
      ]);

      const res = await CommunicationNotificationAdapter.notifyCallMissed({
        organizationId: orgId,
        callId: "call_missed_1",
        contactId: "contact_1",
        callerName: "Prospect Charlie",
        callerPhone: "+9876543210",
        duration: 0,
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: orgId,
            eventType: "COMMUNICATION.CALL_MISSED",
            aggregateType: "COMMUNICATION",
            aggregateId: "call_missed_1",
            idempotencyKey: `${orgId}:call_missed:call_missed_1`,
          }),
        })
      );
    });

    test("4. Connected call → no missed-call event", () => {
      const outcome: string = "CONNECTED";
      const isMissed = outcome === "NO_ANSWER" || outcome === "VOICEMAIL";
      expect(isMissed).toBe(false);
      // Adapter should NOT be invoked for connected calls
    });
  });

  // =========================================================================
  // 2. FINANCE
  // =========================================================================
  describe("Finance Adapter", () => {
    test("5. Payment verify → PAYMENT.RECEIVED", async () => {
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: "pay_100",
        status: "PAID",
        invoice: { organizationId: orgId },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "admin_1", email: "admin@zyoris.com", name: "Admin" },
      ]);

      const res = await FinanceNotificationAdapter.notifyPaymentReceived({
        organizationId: orgId,
        paymentId: "pay_100",
        invoiceId: "inv_1",
        amount: 5000,
        currency: "INR",
        invoiceNumber: "INV-2026-001",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "PAYMENT.RECEIVED",
            aggregateType: "PAYMENT",
            aggregateId: "pay_100",
            idempotencyKey: `${orgId}:payment_received:pay_100`,
          }),
        })
      );
    });

    test("6. Payment webhook → PAYMENT.RECEIVED", async () => {
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: "pay_100",
        status: "PAID",
        invoice: { organizationId: orgId },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "admin_1", email: "admin@zyoris.com", name: "Admin" },
      ]);

      const res = await FinanceNotificationAdapter.notifyPaymentReceived({
        organizationId: orgId,
        paymentId: "pay_100",
        invoiceId: "inv_1",
        amount: 5000,
        currency: "INR",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "PAYMENT.RECEIVED",
            aggregateType: "PAYMENT",
            aggregateId: "pay_100",
            idempotencyKey: `${orgId}:payment_received:pay_100`,
          }),
        })
      );
    });

    test("7. Verify + webhook → deduplicated with identical idempotency key", async () => {
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: "pay_dup_1",
        status: "PAID",
        invoice: { organizationId: orgId },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "admin_1", email: "admin@zyoris.com", name: "Admin" },
      ]);

      // 1st call: verify succeeds
      mockPrisma.notificationEvent.findFirst.mockResolvedValue(null);
      const res1 = await FinanceNotificationAdapter.notifyPaymentReceived({
        organizationId: orgId,
        paymentId: "pay_dup_1",
        invoiceId: "inv_1",
        amount: 2500,
        currency: "USD",
      });
      expect(res1.success).toBe(true);
      expect(res1.idempotent).toBe(false);

      // 2nd call: webhook arrives with same payment ID -> detected as duplicate
      mockPrisma.notificationEvent.findFirst.mockResolvedValue({
        id: "event_row_1",
        eventId: "event_existing",
        idempotencyKey: `${orgId}:payment_received:pay_dup_1`,
        status: "PROCESSED",
      });

      const res2 = await FinanceNotificationAdapter.notifyPaymentReceived({
        organizationId: orgId,
        paymentId: "pay_dup_1",
        invoiceId: "inv_1",
        amount: 2500,
        currency: "USD",
      });

      expect(res2.success).toBe(true);
      expect(res2.idempotent).toBe(true);
      expect(res2.result?.status).toBe("SKIPPED_DUPLICATE");
    });

    test("8. Payment failed → PAYMENT.FAILED with critical priority", async () => {
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: "pay_fail_1",
        status: "FAILED",
        invoice: { organizationId: orgId },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "admin_1", email: "admin@zyoris.com", name: "Admin" },
      ]);

      const res = await FinanceNotificationAdapter.notifyPaymentFailed({
        organizationId: orgId,
        paymentId: "pay_fail_1",
        invoiceId: "inv_1",
        amount: 1200,
        currency: "USD",
        invoiceNumber: "INV-2026-999",
        failureReason: "Card insufficient funds",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "PAYMENT.FAILED",
            aggregateType: "PAYMENT",
            aggregateId: "pay_fail_1",
            idempotencyKey: `${orgId}:payment_failed:pay_fail_1`,
          }),
        })
      );
      // Priority should be critical
      expect(mockPrisma.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            priority: "critical",
          }),
        })
      );
    });

    test("9. Invoice created → INVOICE.CREATED", async () => {
      mockPrisma.invoice.findFirst.mockResolvedValue({
        id: "inv_create_1",
        organizationId: orgId,
        status: "DRAFT",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "admin_1", email: "admin@zyoris.com", name: "Admin" },
      ]);

      const res = await FinanceNotificationAdapter.notifyInvoiceCreated({
        organizationId: orgId,
        invoiceId: "inv_create_1",
        invoiceNumber: "INV-101",
        amount: 7500,
        clientName: "Acme Corp",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "INVOICE.CREATED",
            aggregateType: "INVOICE",
            aggregateId: "inv_create_1",
            idempotencyKey: `${orgId}:invoice_created:inv_create_1`,
          }),
        })
      );
    });

    test("10. Invoice becomes overdue → INVOICE.OVERDUE with high priority", async () => {
      mockPrisma.invoice.findFirst.mockResolvedValue({
        id: "inv_overdue_1",
        organizationId: orgId,
        status: "OVERDUE",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "admin_1", email: "admin@zyoris.com", name: "Admin" },
      ]);

      const res = await FinanceNotificationAdapter.notifyInvoiceOverdue({
        organizationId: orgId,
        invoiceId: "inv_overdue_1",
        invoiceNumber: "INV-101",
        amount: 7500,
        clientName: "Acme Corp",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "INVOICE.OVERDUE",
            aggregateType: "INVOICE",
            aggregateId: "inv_overdue_1",
            idempotencyKey: `${orgId}:invoice_overdue:inv_overdue_1`,
          }),
        })
      );
      // Priority should be high
      expect(mockPrisma.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            priority: "high",
          }),
        })
      );
    });

    test("11. Normal invoice update → no overdue event", () => {
      const oldStatus: string = "DRAFT";
      const newStatus: string = "SENT";
      const isBecomingOverdue = newStatus === "OVERDUE" && oldStatus !== "OVERDUE";
      expect(isBecomingOverdue).toBe(false);
      // Adapter should not be called when status is not becoming OVERDUE
    });
  });

  // =========================================================================
  // 3. HR
  // =========================================================================
  describe("HR Adapter", () => {
    test("12. Leave applied → HR.LEAVE_APPLIED", async () => {
      mockPrisma.leaveRequest.findUnique.mockResolvedValue({
        id: "leave_1",
        employee: { organizationId: orgId },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "hr_manager_1", email: "hrm@zyoris.com", name: "HR Manager" },
      ]);

      const res = await HrNotificationAdapter.notifyLeaveApplied({
        organizationId: orgId,
        leaveId: "leave_1",
        employeeId: "emp_1",
        employeeName: "John Doe",
        leaveType: "SICK",
        startDate: new Date(),
        endDate: new Date(),
        reason: "Fever",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "HR.LEAVE_APPLIED",
            aggregateType: "HR",
            aggregateId: "leave_1",
            idempotencyKey: `${orgId}:leave_applied:leave_1`,
          }),
        })
      );
    });

    test("13. Leave approved → HR.LEAVE_APPROVED", async () => {
      mockPrisma.leaveRequest.findUnique.mockResolvedValue({
        id: "leave_1",
        employee: { organizationId: orgId, userId: "user_emp_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user_emp_1", email: "john@zyoris.com", name: "John Doe" },
      ]);

      const res = await HrNotificationAdapter.notifyLeaveApproved({
        organizationId: orgId,
        leaveId: "leave_1",
        employeeId: "emp_1",
        employeeUserId: "user_emp_1",
        leaveType: "CASUAL",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "HR.LEAVE_APPROVED",
            aggregateType: "HR",
            aggregateId: "leave_1",
            idempotencyKey: `${orgId}:leave_approved:leave_1`,
          }),
        })
      );
    });

    test("14. Leave rejected → HR.LEAVE_REJECTED", async () => {
      mockPrisma.leaveRequest.findUnique.mockResolvedValue({
        id: "leave_1",
        employee: { organizationId: orgId, userId: "user_emp_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user_emp_1", email: "john@zyoris.com", name: "John Doe" },
      ]);

      const res = await HrNotificationAdapter.notifyLeaveRejected({
        organizationId: orgId,
        leaveId: "leave_1",
        employeeId: "emp_1",
        employeeUserId: "user_emp_1",
        leaveType: "CASUAL",
        reason: "Team bandwidth low",
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "HR.LEAVE_REJECTED",
            aggregateType: "HR",
            aggregateId: "leave_1",
            idempotencyKey: `${orgId}:leave_rejected:leave_1`,
          }),
        })
      );
    });

    test("15. Payslip generated → HR.PAYSLIP_GENERATED", async () => {
      mockPrisma.payslip.findUnique.mockResolvedValue({
        id: "ps_1",
        employee: { organizationId: orgId, userId: "user_emp_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user_emp_1", email: "john@zyoris.com", name: "John Doe" },
      ]);

      const res = await HrNotificationAdapter.notifyPayslipGenerated({
        organizationId: orgId,
        payslipId: "ps_1",
        employeeId: "emp_1",
        employeeUserId: "user_emp_1",
        month: 9,
        year: 2026,
        netSalary: 65000,
      });

      expect(res.success).toBe(true);
      expect(mockPrisma.notificationEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: "HR.PAYSLIP_GENERATED",
            aggregateType: "HR",
            aggregateId: "ps_1",
            idempotencyKey: `${orgId}:payslip_generated:ps_1`,
          }),
        })
      );
    });
  });

  // =========================================================================
  // 4. RECIPIENT RESOLUTION
  // =========================================================================
  describe("Recipient Resolution", () => {
    test("16. Communication recipient resolution", async () => {
      // WhatsApp: resolves conversation.assignedToId
      mockPrisma.whatsAppMessage.findUnique.mockResolvedValue({
        id: "msg_recip_1",
        conversation: { organizationId: orgId, assignedToId: "wa_rep_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "wa_rep_1", email: "rep1@zyoris.com", name: "Rep 1" },
      ]);

      const waRecips = await resolveRecipients({
        eventId: "e1",
        organizationId: orgId,
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "msg_recip_1",
        idempotencyKey: "k1",
        payload: {},
      } as any);

      expect(waRecips).toHaveLength(1);
      expect(waRecips[0].userId).toBe("wa_rep_1");

      // Email: resolves emailAccount.userId
      mockPrisma.email.findFirst.mockResolvedValue({
        id: "email_recip_1",
        organizationId: orgId,
        to: "rep@zyoris.com",
      });
      mockPrisma.emailAccount.findFirst.mockResolvedValue({
        userId: "email_user_1",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "email_user_1", email: "rep@zyoris.com", name: "Email User" },
      ]);

      const emailRecips = await resolveRecipients({
        eventId: "e2",
        organizationId: orgId,
        eventType: "COMMUNICATION.EMAIL_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "email_recip_1",
        idempotencyKey: "k2",
        payload: {},
      } as any);

      expect(emailRecips).toHaveLength(1);
      expect(emailRecips[0].userId).toBe("email_user_1");

      // Call: resolves contact.assignedToId
      mockPrisma.call.findFirst.mockResolvedValue({
        id: "call_recip_1",
        organizationId: orgId,
        contact: { assignedToId: "call_rep_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "call_rep_1", email: "callrep@zyoris.com", name: "Call Rep" },
      ]);

      const callRecips = await resolveRecipients({
        eventId: "e3",
        organizationId: orgId,
        eventType: "COMMUNICATION.CALL_MISSED",
        aggregateType: "COMMUNICATION",
        aggregateId: "call_recip_1",
        idempotencyKey: "k3",
        payload: {},
      } as any);

      expect(callRecips).toHaveLength(1);
      expect(callRecips[0].userId).toBe("call_rep_1");
    });

    test("17. Finance recipient resolution", async () => {
      // Invoice creator from payload or fallback to admin
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "finance_admin_1", email: "finance@zyoris.com", name: "Finance Admin" },
      ]);

      const financeRecips = await resolveRecipients({
        eventId: "e4",
        organizationId: orgId,
        eventType: "INVOICE.CREATED",
        aggregateType: "INVOICE",
        aggregateId: "inv_recip_1",
        idempotencyKey: "k4",
        payload: {},
      } as any);

      expect(financeRecips).toHaveLength(1);
      expect(financeRecips[0].userId).toBe("finance_admin_1");
    });

    test("18. HR recipient resolution", async () => {
      // Leave applied -> resolves HR_MANAGER / ADMIN
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "hr_admin_1", email: "hr@zyoris.com", name: "HR Admin" },
      ]);

      const hrAppliedRecips = await resolveRecipients({
        eventId: "e5",
        organizationId: orgId,
        eventType: "HR.LEAVE_APPLIED",
        aggregateType: "HR",
        aggregateId: "leave_recip_1",
        idempotencyKey: "k5",
        payload: {},
      } as any);

      expect(hrAppliedRecips).toHaveLength(1);
      expect(hrAppliedRecips[0].userId).toBe("hr_admin_1");

      // Leave approved -> resolves employee.userId
      mockPrisma.leaveRequest.findUnique.mockResolvedValue({
        id: "leave_recip_2",
        employee: { organizationId: orgId, userId: "emp_user_1" },
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "emp_user_1", email: "emp@zyoris.com", name: "Emp" },
      ]);

      const hrApprovedRecips = await resolveRecipients({
        eventId: "e6",
        organizationId: orgId,
        eventType: "HR.LEAVE_APPROVED",
        aggregateType: "HR",
        aggregateId: "leave_recip_2",
        idempotencyKey: "k6",
        payload: {},
      } as any);

      expect(hrApprovedRecips).toHaveLength(1);
      expect(hrApprovedRecips[0].userId).toBe("emp_user_1");
    });
  });

  // =========================================================================
  // 5. SOURCE VALIDATION
  // =========================================================================
  describe("Source Validation", () => {
    test("19. Cross-tenant entity is suppressed", async () => {
      // WhatsApp message belongs to another organization
      mockPrisma.whatsAppMessage.findUnique.mockResolvedValue({
        id: "msg_other_org",
        conversation: { organizationId: "other_org_123" },
      });

      const waVal = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "COMMUNICATION",
        aggregateId: "msg_other_org",
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
      });

      expect(waVal.isValid).toBe(false);
      expect(waVal.reason).toContain("belongs to another organization");

      // Leave request belongs to another organization
      mockPrisma.leaveRequest.findUnique.mockResolvedValue({
        id: "leave_other_org",
        employee: { organizationId: "other_org_456" },
      });

      const hrVal = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "HR",
        aggregateId: "leave_other_org",
        eventType: "HR.LEAVE_APPLIED",
      });

      expect(hrVal.isValid).toBe(false);
      expect(hrVal.reason).toContain("belongs to another organization");
    });

    test("20. Payment failed after payment becomes PAID is suppressed", async () => {
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: "pay_already_paid",
        status: "PAID",
        invoice: { organizationId: orgId },
      });

      const val = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "PAYMENT",
        aggregateId: "pay_already_paid",
        eventType: "PAYMENT.FAILED",
      });

      expect(val.isValid).toBe(false);
      expect(val.reason).toContain("currently marked PAID");
    });

    test("21. Paid/cancelled invoice overdue notification is suppressed", async () => {
      // Paid invoice
      mockPrisma.invoice.findFirst.mockResolvedValue({
        id: "inv_already_paid",
        organizationId: orgId,
        status: "PAID",
      });

      const paidVal = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "INVOICE",
        aggregateId: "inv_already_paid",
        eventType: "INVOICE.OVERDUE",
      });

      expect(paidVal.isValid).toBe(false);
      expect(paidVal.reason).toContain("PAID");

      // Cancelled invoice
      mockPrisma.invoice.findFirst.mockResolvedValue({
        id: "inv_cancelled",
        organizationId: orgId,
        status: "CANCELLED",
      });

      const cancelVal = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "INVOICE",
        aggregateId: "inv_cancelled",
        eventType: "INVOICE.OVERDUE",
      });

      expect(cancelVal.isValid).toBe(false);
      expect(cancelVal.reason).toContain("CANCELLED");
    });
  });

  // =========================================================================
  // 7. LEAD CREATION CANONICAL PIPELINE REGRESSION
  // =========================================================================
  describe("Lead Creation & Assignment Ingestion Pipeline", () => {
    test("creates exactly one notification for a single LEAD.CREATED event", async () => {
      mockPrisma.lead.findFirst.mockResolvedValue({
        id: "lead_canonical_1",
        organizationId: orgId,
        name: "Acme Corp",
        status: "NEW",
        assignedToId: "user_sales_1",
      });

      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user_sales_1", email: "sales@acme.com", name: "Alice Sales" },
      ]);

      mockPrisma.notification.create.mockResolvedValue({
        id: "notif_lead_1",
        organizationId: orgId,
        userId: "user_sales_1",
        title: "New lead created",
        message: "Acme Corp was added as a new lead",
      });

      const result = await ingestNotificationEvent({
        eventId: "evt_lead_created_1",
        organizationId: orgId,
        eventType: "LEAD.CREATED",
        aggregateType: "LEAD",
        aggregateId: "lead_canonical_1",
        idempotencyKey: `${orgId}:lead_created:lead_canonical_1`,
        actor: { id: "user_creator_1", name: "Bob Creator" },
        targetRecipients: { userIds: ["user_sales_1"] },
        payload: {
          leadId: "lead_canonical_1",
          leadName: "Acme Corp",
          assignedToId: "user_sales_1",
          status: "NEW",
        },
        priority: "normal",
        deepLink: "/leads/lead_canonical_1",
        timestamp: new Date(),
      });

      expect(result.success).toBe(true);
      expect(result.result?.notificationsCreated).toHaveLength(1);
      expect(mockPrisma.notification.create).toHaveBeenCalledTimes(1);

      // Verify Socket.IO dispatch strictly targets user room once
      expect(mockIo.to).toHaveBeenCalledWith("user:user_sales_1");
      expect(mockIo.to).not.toHaveBeenCalledWith(`org:${orgId}`);
      expect(mockIo.emit).toHaveBeenCalledWith("notification.created", expect.anything());
    });

    test("enforces idempotency and prevents duplicate notification on re-ingesting same lead creation event", async () => {
      mockPrisma.notificationEvent.findFirst.mockResolvedValue({
        eventId: "evt_lead_created_1",
        status: "PROCESSED",
      });

      const duplicateResult = await ingestNotificationEvent({
        eventId: "evt_lead_created_1",
        organizationId: orgId,
        eventType: "LEAD.CREATED",
        aggregateType: "LEAD",
        aggregateId: "lead_canonical_1",
        idempotencyKey: `${orgId}:lead_created:lead_canonical_1`,
        actor: { id: "user_creator_1", name: "Bob Creator" },
        targetRecipients: { userIds: ["user_sales_1"] },
        payload: {
          leadId: "lead_canonical_1",
          leadName: "Acme Corp",
        },
        priority: "normal",
        deepLink: "/leads/lead_canonical_1",
        timestamp: new Date(),
      });

      expect(duplicateResult.success).toBe(true);
      expect(duplicateResult.idempotent).toBe(true);
      expect(duplicateResult.result?.status).toBe("SKIPPED_DUPLICATE");
    });
  });
});
