const mockPrisma: any = {
  notificationDelivery: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
    update: jest.fn(),
  },
  notification: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  notificationEvent: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
  },
};

const mockSendEmail = jest.fn();

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../services/emailService", () => ({
  sendEmail: (...args: any[]) => mockSendEmail(...args),
}));
jest.mock("../shared/logger", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  processNotificationDeliveries,
  recoverStaleDeliveries,
  isTransientDeliveryError,
  calculateRetryDelayMs,
  parseRetryMetadata,
  formatRetryMetadata,
} from "../services/notification/deliveryWorker.service";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { notificationMetrics } from "../services/notification/notificationMetrics.service";

describe("Notification Reliability & Delivery Worker (Unit 3)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    notificationMetrics.reset();
    mockPrisma.notificationDelivery.findMany.mockImplementation(async () => []);
  });

  describe("1. Error Classification & Backoff Calculation", () => {
    it("classifies network errors, timeouts, and rate limits as transient", () => {
      expect(isTransientDeliveryError(new Error("connect ECONNRESET 127.0.0.1:443"))).toBe(true);
      expect(isTransientDeliveryError(new Error("request ETIMEDOUT"))).toBe(true);
      expect(isTransientDeliveryError(new Error("HTTP 429 Too Many Requests"))).toBe(true);
      expect(isTransientDeliveryError(new Error("503 Service Unavailable"))).toBe(true);
      expect(isTransientDeliveryError(new Error("P1001 Can't reach database server"))).toBe(true);
    });

    it("classifies missing recipient, bad email, and 550 SMTP errors as permanent", () => {
      expect(isTransientDeliveryError(new Error("Permanent failure: missing or invalid recipient email"))).toBe(false);
      expect(isTransientDeliveryError(new Error("user not found"))).toBe(false);
      expect(isTransientDeliveryError(new Error("550 Mailbox unavailable"))).toBe(false);
      expect(isTransientDeliveryError(new Error("Unsupported channel: PUSH"))).toBe(false);
    });

    it("calculates exponential backoff capped at 60 seconds", () => {
      expect(calculateRetryDelayMs(1, 1000)).toBe(1000);
      expect(calculateRetryDelayMs(2, 1000)).toBe(2000);
      expect(calculateRetryDelayMs(3, 1000)).toBe(4000);
      expect(calculateRetryDelayMs(10, 1000)).toBe(60000);
    });

    it("formats and parses structured retry metadata reliably", () => {
      const targetDate = new Date("2026-09-21T21:00:00.000Z");
      const formatted = formatRetryMetadata(targetDate, "Connection reset by peer");
      expect(formatted.startsWith("RETRY_SCHEDULED:nextRetryAt=")).toBe(true);

      const parsed = parseRetryMetadata(formatted);
      expect(parsed.nextRetryAt?.toISOString()).toBe(targetDate.toISOString());
      expect(parsed.cleanError).toBe("Connection reset by peer");

      // Regular unstructured error returns clean string
      const unstructured = parseRetryMetadata("Direct SMTP Failure");
      expect(unstructured.nextRetryAt).toBeNull();
      expect(unstructured.cleanError).toBe("Direct SMTP Failure");
    });
  });

  describe("2. Successful EMAIL Delivery", () => {
    it("claims pending delivery, fetches recipient, sends email, and transitions to SENT", async () => {
      const mockCandidate = {
        id: "del_1",
        notificationId: "notif_1",
        channel: "EMAIL",
        status: "PENDING",
        attempts: 0,
        error: null,
      };

      const mockNotification = {
        id: "notif_1",
        userId: "user_1",
        title: "Task Assigned",
        message: "You have been assigned to Project Alpha",
        deepLink: "/tasks/task_123",
        user: {
          id: "user_1",
          email: "alex@company.com",
          name: "Alex Johnson",
        },
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      // Atomic CAS claim returns count: 1 (won the claim)
      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: mockNotification,
      });
      mockSendEmail.mockResolvedValueOnce({ id: "resend_msg_123" });
      mockPrisma.notificationDelivery.update.mockResolvedValueOnce({
        id: "del_1",
        status: "SENT",
        sentAt: new Date(),
        error: null,
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.succeeded).toBe(1);
      expect(result.failed).toBe(0);
      expect(result.retried).toBe(0);

      // Verify CAS claim
      expect(mockPrisma.notificationDelivery.updateMany).toHaveBeenCalledWith({
        where: { id: "del_1", status: "PENDING" },
        data: expect.objectContaining({
          status: "PROCESSING",
          attempts: { increment: 1 },
        }),
      });

      // Verify email was sent with appropriate content
      expect(mockSendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "alex@company.com",
          subject: "Task Assigned",
          body: expect.stringContaining("Project Alpha"),
        })
      );

      // Verify delivery marked SENT
      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_1" },
        data: {
          status: "SENT",
          sentAt: expect.any(Date),
          error: null,
        },
      });

      expect(notificationMetrics.getMetrics().deliveries.succeeded).toBe(1);
    });
  });

  describe("3. Transient Failure and Retry Backoff", () => {
    it("increments attempts, remains PENDING, and records retry schedule on transient network error", async () => {
      const mockCandidate = {
        id: "del_transient",
        notificationId: "notif_transient",
        channel: "EMAIL",
        status: "PENDING",
        attempts: 0,
        error: null,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: {
          id: "notif_transient",
          title: "Deal Won",
          message: "New deal closed",
          user: { email: "sales@company.com" },
        },
      });

      mockSendEmail.mockRejectedValueOnce(new Error("connect ECONNRESET 127.0.0.1:443"));

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.succeeded).toBe(0);
      expect(result.retried).toBe(1);
      expect(result.failed).toBe(0);

      // Verify record is kept in PENDING status with RETRY_SCHEDULED error
      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_transient" },
        data: {
          status: "PENDING",
          error: expect.stringContaining("RETRY_SCHEDULED:nextRetryAt="),
        },
      });

      expect(notificationMetrics.getMetrics().deliveries.transientRetried).toBe(1);
    });

    it("skips candidate when retry backoff window is still active", async () => {
      const futureDate = new Date(Date.now() + 60000); // 1 minute in future
      const mockCandidate = {
        id: "del_waiting",
        channel: "EMAIL",
        status: "PENDING",
        attempts: 1,
        error: formatRetryMetadata(futureDate, "ECONNRESET"),
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(0);
      // updateMany CAS was NOT attempted because backoff is active
      expect(mockPrisma.notificationDelivery.updateMany).not.toHaveBeenCalled();
      expect(mockSendEmail).not.toHaveBeenCalled();
    });
  });

  describe("4. Permanent Failure", () => {
    it("marks delivery FAILED immediately without retry when recipient email is missing or invalid", async () => {
      const mockCandidate = {
        id: "del_invalid_user",
        notificationId: "notif_bad",
        channel: "EMAIL",
        status: "PENDING",
        attempts: 0,
        error: null,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: {
          id: "notif_bad",
          title: "Alert",
          user: null, // No user or email
        },
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.retried).toBe(0);

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_invalid_user" },
        data: {
          status: "FAILED",
          error: expect.stringContaining("missing or invalid recipient email"),
        },
      });

      expect(notificationMetrics.getMetrics().deliveries.permanentFailed).toBe(1);
    });
  });

  describe("5. Maximum Retries Exceeded (Terminal Failure)", () => {
    it("transitions to FAILED with terminal reason when attempts reach maximum threshold", async () => {
      const mockCandidate = {
        id: "del_max_retries",
        notificationId: "notif_retry",
        channel: "EMAIL",
        status: "PENDING",
        attempts: 2, // 2 prior attempts
        error: null,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 3, // incremented to 3 (MAX_DELIVERY_ATTEMPTS)
        notification: {
          id: "notif_retry",
          title: "System Notification",
          user: { email: "dev@company.com" },
        },
      });

      // Transient network error again
      mockSendEmail.mockRejectedValueOnce(new Error("ETIMEDOUT"));

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.retried).toBe(0);

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_max_retries" },
        data: {
          status: "FAILED",
          error: expect.stringContaining("Terminal failure: MAX_RETRIES_EXCEEDED"),
        },
      });

      expect(notificationMetrics.getMetrics().deliveries.terminalFailed).toBe(1);
    });
  });

  describe("6. Stale PROCESSING Lease Recovery", () => {
    it("recovers deliveries stuck in PROCESSING beyond stale threshold back to PENDING", async () => {
      const staleTimestamp = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10 mins ago
      const stuckDelivery = {
        id: "del_stuck_worker",
        status: "PROCESSING",
        error: `CLAIMED:${staleTimestamp}`,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PROCESSING") {
          return [stuckDelivery];
        }
        return [];
      });

      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });

      const recovered = await recoverStaleDeliveries();

      expect(recovered).toBe(1);
      expect(mockPrisma.notificationDelivery.updateMany).toHaveBeenCalledWith({
        where: { id: "del_stuck_worker", status: "PROCESSING" },
        data: {
          status: "PENDING",
          error: expect.stringContaining("STALE_RECOVERED"),
        },
      });
    });

    it("does not reset active PROCESSING deliveries within the lease threshold", async () => {
      const recentTimestamp = new Date(Date.now() - 30 * 1000).toISOString(); // 30 seconds ago
      const activeDelivery = {
        id: "del_active_worker",
        status: "PROCESSING",
        error: `CLAIMED:${recentTimestamp}`,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PROCESSING") {
          return [activeDelivery];
        }
        return [];
      });

      const recovered = await recoverStaleDeliveries();

      expect(recovered).toBe(0);
      expect(mockPrisma.notificationDelivery.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("7. Concurrent Worker Claiming (CAS Guard)", () => {
    it("only dispatches delivery if the worker successfully wins the atomic CAS claim", async () => {
      const mockCandidate = {
        id: "del_concurrent",
        channel: "EMAIL",
        status: "PENDING",
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      // Worker lost race to another process: updateMany returns count: 0
      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 0 });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(0);
      expect(result.succeeded).toBe(0);
      // Sender was NOT invoked by the loser worker
      expect(mockSendEmail).not.toHaveBeenCalled();
      expect(mockPrisma.notificationDelivery.update).not.toHaveBeenCalled();
    });
  });

  describe("8. Unsupported Delivery Channels", () => {
    it("marks PUSH delivery FAILED with explicit unsupported error", async () => {
      const mockCandidate = {
        id: "del_push",
        notificationId: "notif_push",
        channel: "PUSH",
        status: "PENDING",
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: { title: "Push Alert" },
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_push" },
        data: {
          status: "FAILED",
          error: "Unsupported channel: PUSH (no provider configured)",
        },
      });

      expect(notificationMetrics.getMetrics().deliveries.permanentFailed).toBe(1);
    });

    it("marks WHATSAPP delivery FAILED when no compatible notification text sender is configured", async () => {
      const mockCandidate = {
        id: "del_wa",
        notificationId: "notif_wa",
        channel: "WHATSAPP",
        status: "PENDING",
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") {
          return [mockCandidate];
        }
        return [];
      });

      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: { title: "WhatsApp Alert" },
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_wa" },
        data: {
          status: "FAILED",
          error: "Unsupported channel: WHATSAPP (no notification text sender configured)",
        },
      });

      expect(notificationMetrics.getMetrics().deliveries.permanentFailed).toBe(1);
    });
  });

  describe("9. Ingestion Duplicate Race & Idempotency Concurrency Guard", () => {
    it("suppresses duplicate orchestration when concurrent event hits unique constraint collision", async () => {
      const eventPayload = {
        eventId: "evt_race_100",
        organizationId: "org_test",
        eventType: "TASK.ASSIGNED",
        aggregateType: "TASK",
        aggregateId: "task_race_1",
        idempotencyKey: "idemp_race_100",
        timestamp: new Date().toISOString(),
        payload: { message: "Concurrent test" },
      };

      // Both threads query findFirst and see null
      mockPrisma.notificationEvent.findFirst.mockResolvedValueOnce(null);

      // Thread B's create fails because Thread A just created it (P2002 unique constraint violation)
      const p2002Error: any = new Error("Unique constraint failed on the fields: (`organizationId`,`idempotencyKey`)");
      p2002Error.code = "P2002";
      mockPrisma.notificationEvent.create.mockRejectedValueOnce(p2002Error);

      const response = await ingestNotificationEvent(eventPayload);

      expect(response.success).toBe(true);
      expect(response.idempotent).toBe(true);
      expect(response.result?.status).toBe("SKIPPED_DUPLICATE");
      expect(response.result?.reason).toContain("Concurrent duplicate event ingestion detected");
      expect(notificationMetrics.getMetrics().eventsSkippedDuplicate).toBe(1);
    });

    it("suppresses duplicate orchestration when existing event is already in PENDING status", async () => {
      const eventPayload = {
        eventId: "evt_pending_race",
        organizationId: "org_test",
        eventType: "DEAL.WON",
        aggregateType: "DEAL",
        aggregateId: "deal_1",
        idempotencyKey: "idemp_pending_1",
        timestamp: new Date().toISOString(),
        payload: { message: "Deal in flight" },
      };

      // findFirst finds an in-flight PENDING event
      mockPrisma.notificationEvent.findFirst.mockResolvedValueOnce({
        eventId: "evt_pending_race",
        status: "PENDING",
      });

      const response = await ingestNotificationEvent(eventPayload);

      expect(response.success).toBe(true);
      expect(response.idempotent).toBe(true);
      expect(response.result?.status).toBe("SKIPPED_DUPLICATE");
      expect(mockPrisma.notificationEvent.create).not.toHaveBeenCalled();
      expect(notificationMetrics.getMetrics().eventsSkippedDuplicate).toBe(1);
    });
  });
});
