const mockPrisma: any = {
  reminder: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn(),
  },
  task: {
    findUnique: jest.fn(),
  },
  leadFollowUp: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  role: {
    findUnique: jest.fn(),
  },
  notification: {
    create: jest.fn(),
    update: jest.fn(),
    findFirst: jest.fn(),
  },
  notificationEvent: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
};

const mockIo = {
  to: jest.fn().mockReturnThis(),
  emit: jest.fn(),
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../lib/socket", () => ({ getIO: () => mockIo }));
jest.mock("../services/emailService", () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));
jest.mock("../services/notification/eventIngestion.service", () => ({
  ingestNotificationEvent: jest.fn().mockResolvedValue({ success: true, idempotent: false }),
}));

import { runReminderEngine } from "../services/reminderEngine.service";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { sendEmail } from "../services/emailService";

describe("BE-2 Task 1: Reminder Engine E2E & Hardening Pipeline", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIo.to.mockReturnThis();
    mockPrisma.reminder.findMany.mockResolvedValue([]);
    mockPrisma.leadFollowUp.findMany.mockResolvedValue([]);
    (ingestNotificationEvent as jest.Mock).mockResolvedValue({ success: true, idempotent: false });
    (sendEmail as jest.Mock).mockResolvedValue({ success: true });
  });

  describe("1. Phase 3A: Source Re-Check & Stale Suppression", () => {
    it("suppresses delivery when associated task is already DONE", async () => {
      const now = new Date();
      const candidate = {
        id: "rem_task_done",
        organizationId: "org_1",
        createdById: "user_1",
        assignedToId: "user_1",
        leadId: null,
        title: "Task reminder",
        message: "Check task",
        dueAt: new Date(now.getTime() - 1000),
        status: "PENDING",
        channel: "BROWSER",
        recurrence: "NONE",
        snoozedUntil: null,
        metadata: { taskId: "task_123" },
      };

      // Call 1: recoverStaleReminderClaims -> []
      // Call 2: dueReminders -> [candidate]
      mockPrisma.reminder.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      mockPrisma.reminder.updateMany.mockResolvedValueOnce({ count: 1 }); // claim succeeds
      mockPrisma.reminder.findUnique.mockResolvedValueOnce(candidate); // live re-read
      mockPrisma.task.findUnique.mockResolvedValueOnce({ id: "task_123", status: "DONE", dueDate: candidate.dueAt }); // source is DONE

      await runReminderEngine();

      // Verify reminder was completed via source check suppression
      expect(mockPrisma.reminder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: candidate.id },
          data: expect.objectContaining({
            status: "COMPLETED",
            snoozedUntil: null,
            metadata: expect.objectContaining({
              completionReason: "SOURCE_COMPLETED",
            }),
          }),
        })
      );

      // Verify delivery was suppressed
      expect(ingestNotificationEvent).not.toHaveBeenCalled();
    });

    it("suppresses delivery and reschedules when task dueDate changed", async () => {
      const now = new Date();
      const oldDueAt = new Date(now.getTime() - 1000);
      const newDueAt = new Date(now.getTime() + 86400000); // tomorrow

      const candidate = {
        id: "rem_task_resched",
        organizationId: "org_1",
        createdById: "user_1",
        assignedToId: "user_1",
        leadId: null,
        title: "Task reminder",
        message: "Check task",
        dueAt: oldDueAt,
        status: "PENDING",
        channel: "BROWSER",
        recurrence: "NONE",
        snoozedUntil: null,
        metadata: { taskId: "task_123" },
      };

      mockPrisma.reminder.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      mockPrisma.reminder.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.reminder.findUnique.mockResolvedValueOnce(candidate);
      mockPrisma.task.findUnique.mockResolvedValueOnce({ id: "task_123", status: "TODO", dueDate: newDueAt });

      await runReminderEngine();

      // Verify reminder dueAt was updated to match task
      expect(mockPrisma.reminder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: candidate.id },
          data: expect.objectContaining({
            dueAt: newDueAt,
            snoozedUntil: null,
          }),
        })
      );

      // Verify delivery was suppressed
      expect(ingestNotificationEvent).not.toHaveBeenCalled();
    });

    it("suppresses delivery when associated lead follow-up was deleted", async () => {
      const now = new Date();
      const candidate = {
        id: "rem_followup_deleted",
        organizationId: "org_1",
        createdById: "user_1",
        assignedToId: "user_1",
        leadId: "lead_1",
        title: "Follow-up reminder",
        message: "Call lead",
        dueAt: new Date(now.getTime() - 1000),
        status: "PENDING",
        channel: "BROWSER",
        recurrence: "NONE",
        snoozedUntil: null,
        metadata: { leadFollowUpId: "fu_999" },
      };

      mockPrisma.reminder.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      mockPrisma.reminder.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.reminder.findUnique.mockResolvedValueOnce(candidate);
      mockPrisma.leadFollowUp.findUnique.mockResolvedValueOnce(null); // deleted!

      await runReminderEngine();

      expect(mockPrisma.reminder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: candidate.id },
          data: expect.objectContaining({
            status: "SKIPPED",
            snoozedUntil: null,
            metadata: expect.objectContaining({
              skippedReason: "SOURCE_DELETED",
            }),
          }),
        })
      );

      expect(ingestNotificationEvent).not.toHaveBeenCalled();
    });
  });

  describe("2. Phase 4: Atomic Claim & Concurrency Race Protection", () => {
    it("skips reminder if updateMany CAS count === 0 (contested lease)", async () => {
      const now = new Date();
      const candidate = {
        id: "rem_race_contested",
        organizationId: "org_1",
        createdById: "user_1",
        assignedToId: "user_1",
        leadId: null,
        title: "Contested reminder",
        message: "Worker B race",
        dueAt: new Date(now.getTime() - 1000),
        status: "PENDING",
        channel: "BROWSER",
        recurrence: "NONE",
        snoozedUntil: null,
        metadata: {},
      };

      mockPrisma.reminder.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      // Worker B CAS fails (Worker A already updated it)
      mockPrisma.reminder.updateMany.mockResolvedValueOnce({ count: 0 });

      await runReminderEngine();

      // Worker B did not read live entity or deliver
      expect(mockPrisma.reminder.findUnique).not.toHaveBeenCalled();
      expect(ingestNotificationEvent).not.toHaveBeenCalled();
    });

    it("recovers stale leases from crashed workers", async () => {
      const pastTime = new Date(Date.now() - 300000); // 5 mins ago
      const staleReminder = {
        id: "rem_crashed_worker",
        status: "PENDING",
        metadata: {
          someCustomKey: "val_123",
          claim: {
            workerId: "crashed-pid-1",
            claimedAt: pastTime.toISOString(),
            leaseExpiresAt: pastTime.toISOString(),
            originalStatus: "PENDING",
          },
        },
      };

      // Step 1 recover sweep finds the stale reminder
      mockPrisma.reminder.findMany
        .mockResolvedValueOnce([staleReminder]) // for recoverStaleReminderClaims
        .mockResolvedValueOnce([]); // for dueReminders

      await runReminderEngine();

      expect(mockPrisma.reminder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: staleReminder.id },
          data: expect.objectContaining({
            status: "PENDING",
            snoozedUntil: null,
            metadata: { someCustomKey: "val_123" }, // claim stripped, custom key kept
          }),
        })
      );
    });

    it("never recovers or alters active genuine user snoozes", async () => {
      const userSnooze = {
        id: "rem_user_snooze",
        status: "SNOOZED",
        metadata: {
          userNotes: "User requested 2 hour snooze",
        },
      };

      mockPrisma.reminder.findMany
        .mockResolvedValueOnce([userSnooze]) // for recoverStaleReminderClaims
        .mockResolvedValueOnce([]);

      await runReminderEngine();

      // User snooze has no claim, so update must not be called
      expect(mockPrisma.reminder.update).not.toHaveBeenCalled();
    });
  });

  describe("3. Phase 5: Delivery Ingestion, Retry Backoff & Escalation", () => {
    it("delivers due standalone reminder through BE-1 and marks it COMPLETED", async () => {
      const now = new Date();
      const candidate = {
        id: "rem_valid_due",
        organizationId: "org_1",
        createdById: "user_1",
        assignedToId: "user_1",
        leadId: null,
        title: "Valid reminder",
        message: "Everything ready",
        dueAt: new Date(now.getTime() - 5000),
        status: "PENDING",
        channel: "BROWSER",
        recurrence: "NONE",
        snoozedUntil: null,
        metadata: {},
      };

      mockPrisma.reminder.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      mockPrisma.reminder.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.reminder.findUnique.mockResolvedValueOnce(candidate);
      mockPrisma.user.findUnique.mockResolvedValueOnce({ email: "user@test.com" });

      await runReminderEngine();

      expect(ingestNotificationEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateType: "TASK",
          aggregateId: candidate.id,
          organizationId: candidate.organizationId,
          payload: expect.objectContaining({
            title: candidate.title,
            source: "REMINDER_ENGINE",
          }),
        })
      );

      // Completed successfully with lease cleared
      expect(mockPrisma.reminder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: candidate.id },
          data: expect.objectContaining({
            status: "COMPLETED",
            snoozedUntil: null,
          }),
        })
      );
    });

    it("schedules exponential backoff on transient failure and clears worker lease", async () => {
      const now = new Date();
      const candidate = {
        id: "rem_transient_err",
        organizationId: "org_1",
        createdById: "user_1",
        assignedToId: "user_1",
        leadId: null,
        title: "Flaky reminder",
        message: "Delivery will fail",
        dueAt: new Date(now.getTime() - 1000),
        status: "PENDING",
        channel: "BROWSER",
        recurrence: "NONE",
        snoozedUntil: null,
        metadata: {},
      };

      mockPrisma.reminder.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      mockPrisma.reminder.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.reminder.findUnique.mockResolvedValueOnce(candidate);
      mockPrisma.user.findUnique.mockResolvedValueOnce({ email: "user@test.com" });

      // Simulate transient network failure
      (ingestNotificationEvent as jest.Mock).mockRejectedValueOnce(new Error("connect ECONNRESET 127.0.0.1:443"));

      await runReminderEngine();

      // Verify retry metadata and exponential delay scheduled
      expect(mockPrisma.reminder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: candidate.id },
          data: expect.objectContaining({
            status: "PENDING",
            snoozedUntil: expect.any(Date),
            metadata: expect.objectContaining({
              retry: expect.objectContaining({
                attempts: 1,
                terminal: false,
                lastError: expect.stringContaining("ECONNRESET"),
              }),
            }),
          }),
        })
      );
    });

    it("marks reminder SKIPPED on terminal failure when max retries exceeded", async () => {
      const now = new Date();
      const candidate = {
        id: "rem_max_retries",
        organizationId: "org_1",
        createdById: "user_1",
        assignedToId: "user_1",
        leadId: null,
        title: "Persistent failure",
        message: "Fail attempt 3",
        dueAt: new Date(now.getTime() - 1000),
        status: "PENDING",
        channel: "BROWSER",
        recurrence: "NONE",
        snoozedUntil: null,
        metadata: {
          retry: {
            attempts: 2, // already failed twice
            lastAttemptAt: new Date(now.getTime() - 10000).toISOString(),
          },
        },
      };

      mockPrisma.reminder.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      mockPrisma.reminder.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.reminder.findUnique.mockResolvedValueOnce(candidate);
      mockPrisma.user.findUnique.mockResolvedValueOnce({ email: "user@test.com" });

      (ingestNotificationEvent as jest.Mock).mockRejectedValueOnce(new Error("connect ETIMEDOUT"));

      await runReminderEngine();

      expect(mockPrisma.reminder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: candidate.id },
          data: expect.objectContaining({
            status: "SKIPPED",
            snoozedUntil: null,
            metadata: expect.objectContaining({
              skippedReason: "MAX_RETRIES_EXCEEDED",
              retry: expect.objectContaining({
                attempts: 3,
                terminal: true,
              }),
            }),
          }),
        })
      );
    });
  });
});
