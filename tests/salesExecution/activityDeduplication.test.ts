import { Prisma } from "@prisma/client";
import { ActivityCaptureService } from "../../src/services/activityCapture/activityCapture.service";
import { activityDeduplicationService } from "../../src/services/activityCapture/activityDeduplication.service";

describe("Sales Activity Capture - Idempotency & Deduplication", () => {
  const orgId = "org_dedupe_test_01";
  let service: ActivityCaptureService;
  let mockDb: any;
  let createdActivities: any[] = [];

  beforeEach(() => {
    createdActivities = [];

    mockDb = {
      capturedActivity: {
        findUnique: jest.fn().mockImplementation(async ({ where }) => {
          if (where.organizationId_idempotencyKey) {
            return (
              createdActivities.find(
                (a) =>
                  a.organizationId === where.organizationId_idempotencyKey.organizationId &&
                  a.idempotencyKey === where.organizationId_idempotencyKey.idempotencyKey
              ) || null
            );
          }
          if (where.id) {
            return createdActivities.find((a) => a.id === where.id) || null;
          }
          return null;
        }),
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          return (
            createdActivities.find((a) => {
              if (where.organizationId && a.organizationId !== where.organizationId) return false;
              if (where.fingerprint && a.fingerprint !== where.fingerprint) return false;
              if (where.occurredAt?.gte && a.occurredAt < where.occurredAt.gte) return false;
              if (where.occurredAt?.lte && a.occurredAt > where.occurredAt.lte) return false;
              return true;
            }) || null
          );
        }),
        create: jest.fn().mockImplementation(async ({ data }) => {
          const record = {
            id: `act_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          createdActivities.push(record);
          return record;
        }),
      },
      activityManualReview: {
        create: jest.fn().mockResolvedValue({ id: "rev_1" }),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      contact: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      deal: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      leadSignal: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "sig_1" }),
      },
      leadSignalEvent: {
        upsert: jest.fn().mockResolvedValue({ id: "evt_1" }),
      },
    };

    service = new ActivityCaptureService();
  });

  it("creates activity on first ingestion and returns UNIQUE status", async () => {
    const payload = {
      messageId: "unique_msg_001",
      from: "lead@client.com",
      to: "sales@zyoris.com",
      subject: "Inquiry about CRM sync",
      body: "Does Zyoris support bi-directional sync?",
    };

    const result = await service.captureActivity(
      {
        organizationId: orgId,
        channel: "EMAIL",
        source: "GMAIL",
        externalId: "unique_msg_001",
        payload,
      },
      mockDb
    );

    expect(result.isDuplicate).toBe(false);
    expect(result.duplicateStatus).toBe("UNIQUE");
    expect(createdActivities).toHaveLength(1);
    expect(mockDb.capturedActivity.create).toHaveBeenCalledTimes(1);
  });

  it("prevents duplicate creation on repeated provider delivery with same externalId", async () => {
    const payload = {
      messageId: "repeated_msg_002",
      from: "lead@client.com",
      to: "sales@zyoris.com",
      subject: "Follow-up",
      body: "Following up on my previous email.",
    };

    // First ingestion
    const firstResult = await service.captureActivity(
      {
        organizationId: orgId,
        channel: "EMAIL",
        source: "GMAIL",
        externalId: "repeated_msg_002",
        payload,
      },
      mockDb
    );

    expect(firstResult.isDuplicate).toBe(false);
    expect(createdActivities).toHaveLength(1);

    // Second ingestion with identical externalId
    const secondResult = await service.captureActivity(
      {
        organizationId: orgId,
        channel: "EMAIL",
        source: "GMAIL",
        externalId: "repeated_msg_002",
        payload,
      },
      mockDb
    );

    expect(secondResult.isDuplicate).toBe(true);
    expect(secondResult.duplicateStatus).toBe("EXACT_DUPLICATE");
    expect(secondResult.activity.id).toBe(firstResult.activity.id);
    expect(secondResult.deduplicationReason).toContain("Exact duplicate detected");
    // Ensure no additional record created
    expect(createdActivities).toHaveLength(1);
    expect(mockDb.capturedActivity.create).toHaveBeenCalledTimes(1);
  });

  it("detects likely duplicates using stable fingerprint within 30-minute window", async () => {
    const now = new Date();

    // Ingest first call without externalId
    const firstResult = await service.captureActivity(
      {
        organizationId: orgId,
        channel: "CALLS",
        source: "CALLS",
        occurredAt: now,
        payload: {
          caller: "+15551112222",
          callee: "+15553334444",
          direction: "OUTBOUND",
          duration: 180,
          notes: "Discussed security SLA requirements.",
        },
      },
      mockDb
    );

    expect(firstResult.isDuplicate).toBe(false);
    expect(createdActivities).toHaveLength(1);

    // Ingest second call with identical attributes 5 minutes later
    const fiveMinutesLater = new Date(now.getTime() + 5 * 60 * 1000);
    const secondResult = await service.captureActivity(
      {
        organizationId: orgId,
        channel: "CALLS",
        source: "CALLS",
        occurredAt: fiveMinutesLater,
        payload: {
          caller: "+15551112222",
          callee: "+15553334444",
          direction: "OUTBOUND",
          duration: 180,
          notes: "Discussed security SLA requirements.",
        },
      },
      mockDb
    );

    expect(secondResult.isDuplicate).toBe(true);
    expect(secondResult.duplicateStatus).toBe("LIKELY_DUPLICATE");
    expect(secondResult.deduplicationReason).toContain("Likely duplicate detected");
    expect(createdActivities).toHaveLength(1);
  });

  it("safely handles race condition when Prisma raises unique constraint error P2002", async () => {
    const existingRecord = {
      id: "act_concurrent_123",
      organizationId: orgId,
      channel: "EMAIL",
      idempotencyKey: "concurrent_key_abc",
      identityStatus: "RESOLVED",
      identityConfidence: 0.95,
      createdAt: new Date(),
    };

    // Pre-check finds nothing (simulating race before creation)
    mockDb.capturedActivity.findUnique.mockResolvedValueOnce(null);

    // Create throws P2002 Unique Constraint Violation
    const p2002Error = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed on the fields: (`organizationId`, `idempotencyKey`)",
      {
        code: "P2002",
        clientVersion: "5.22.0",
      }
    );
    mockDb.capturedActivity.create.mockRejectedValueOnce(p2002Error);

    // After P2002, query for existing record returns the concurrently inserted record
    mockDb.capturedActivity.findUnique.mockResolvedValueOnce(existingRecord);

    const result = await service.captureActivity(
      {
        organizationId: orgId,
        channel: "EMAIL",
        source: "GMAIL",
        externalId: "concurrent_event_999",
        payload: {
          messageId: "concurrent_event_999",
          from: "lead@client.com",
          to: "sales@zyoris.com",
          subject: "Concurrent Delivery Test",
          body: "Testing race condition handling.",
        },
      },
      mockDb
    );

    expect(result.isDuplicate).toBe(true);
    expect(result.duplicateStatus).toBe("EXACT_DUPLICATE");
    expect(result.activity.id).toBe("act_concurrent_123");
    expect(result.deduplicationReason).toContain("Concurrent identical activity delivery caught");
  });

  it("allows legitimate repeated activities with distinct content or different participants", async () => {
    const payload1 = {
      from: "+15551111111",
      to: "+15552222222",
      text: "First message: Hello!",
    };

    const payload2 = {
      from: "+15551111111",
      to: "+15552222222",
      text: "Second message: Are you available for a quick call?",
    };

    const res1 = await service.captureActivity(
      { organizationId: orgId, channel: "WHATSAPP", payload: payload1 },
      mockDb
    );
    const res2 = await service.captureActivity(
      { organizationId: orgId, channel: "WHATSAPP", payload: payload2 },
      mockDb
    );

    expect(res1.isDuplicate).toBe(false);
    expect(res2.isDuplicate).toBe(false);
    expect(createdActivities).toHaveLength(2);
  });
});
