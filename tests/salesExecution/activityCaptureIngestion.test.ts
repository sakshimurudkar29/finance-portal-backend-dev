import { ActivityCaptureService } from "../../src/services/activityCapture/activityCapture.service";
import { activityAdapterRegistry } from "../../src/services/activityCapture/adapters/registry";

describe("Sales Activity Capture - Ingestion & Normalization", () => {
  const orgId = "org_sales_test_01";
  let service: ActivityCaptureService;
  let mockDb: any;
  let createdActivities: any[] = [];
  let createdReviews: any[] = [];

  beforeEach(() => {
    createdActivities = [];
    createdReviews = [];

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
              if (where.id && a.id !== where.id) return false;
              return true;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where }) => {
          return createdActivities.filter((a) => a.organizationId === where.organizationId);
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
        count: jest.fn().mockImplementation(async () => createdActivities.length),
      },
      activityManualReview: {
        create: jest.fn().mockImplementation(async ({ data }) => {
          const record = {
            id: `rev_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          createdReviews.push(record);
          return record;
        }),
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

  describe("Channel Normalization", () => {
    it("normalizes and ingests Email activity", async () => {
      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "EMAIL",
          source: "GMAIL",
          externalId: "gmail_msg_101",
          payload: {
            messageId: "gmail_msg_101",
            from: "alice@customer.com",
            to: ["sales@zyoris.com"],
            subject: "Pricing Inquiry for Enterprise Tier",
            body: "We are evaluating Zyoris for our 500-person sales team.",
          },
        },
        mockDb
      );

      expect(result.isDuplicate).toBe(false);
      expect(result.duplicateStatus).toBe("UNIQUE");
      expect(result.activity.channel).toBe("EMAIL");
      expect(result.activity.activityType).toBe("EMAIL.RECEIVED");
      expect(result.activity.subject).toBe("Pricing Inquiry for Enterprise Tier");
      expect(result.activity.actor.email).toBe("alice@customer.com");
      expect(result.activity.participants).toHaveLength(2);
      expect(result.activity.participants[0]).toMatchObject({
        email: "alice@customer.com",
        role: "FROM",
      });
      expect(mockDb.capturedActivity.create).toHaveBeenCalled();
    });

    it("normalizes and ingests Calendar activity", async () => {
      const now = new Date();
      const endTime = new Date(now.getTime() + 30 * 60 * 1000);

      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "CALENDAR",
          source: "GOOGLE_CALENDAR",
          externalId: "gcal_evt_201",
          payload: {
            eventId: "gcal_evt_201",
            title: "Executive Product Demo",
            organizer: "sales@zyoris.com",
            attendees: ["bob@enterprise.com", "carol@enterprise.com"],
            startTime: now.toISOString(),
            endTime: endTime.toISOString(),
            location: "Google Meet",
            meetingLink: "https://meet.google.com/abc-defg-hij",
          },
        },
        mockDb
      );

      expect(result.isDuplicate).toBe(false);
      expect(result.activity.channel).toBe("CALENDAR");
      expect(result.activity.activityType).toBe("CALENDAR.EVENT");
      expect(result.activity.subject).toBe("Executive Product Demo");
      expect(result.activity.participants).toHaveLength(3); // 1 organizer + 2 attendees
      expect(result.activity.sourceMetadata).toMatchObject({
        meetingLink: "https://meet.google.com/abc-defg-hij",
      });
    });

    it("normalizes and ingests Calls activity", async () => {
      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "CALLS",
          source: "TWILIO",
          externalId: "CA_call_sid_301",
          payload: {
            callSid: "CA_call_sid_301",
            caller: "+15551234567",
            callee: "+15559876543",
            direction: "OUTBOUND",
            duration: 420,
            status: "COMPLETED",
            notes: "Prospect requested a revised quote with annual billing discount.",
          },
        },
        mockDb
      );

      expect(result.isDuplicate).toBe(false);
      expect(result.activity.channel).toBe("CALLS");
      expect(result.activity.activityType).toBe("CALL.LOGGED");
      expect(result.activity.content).toBe(
        "Prospect requested a revised quote with annual billing discount."
      );
      expect(result.activity.sourceMetadata.duration).toBe(420);
      expect(result.activity.participants).toHaveLength(2);
    });

    it("normalizes and ingests Meetings activity", async () => {
      const now = new Date();
      const end = new Date(now.getTime() + 45 * 60 * 1000);

      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "MEETINGS",
          source: "ZOOM",
          externalId: "zoom_meet_401",
          payload: {
            meetingId: "zoom_meet_401",
            title: "Q3 Business Review",
            provider: "ZOOM",
            organizer: "account-exec@zyoris.com",
            attendees: [
              { name: "David Kim", email: "david@acme.com" },
              { name: "Elena Rostova", email: "elena@acme.com" },
            ],
            startTime: now.toISOString(),
            endTime: end.toISOString(),
            transcript: "Discussion on scaling database capacity and SLA commitments.",
          },
        },
        mockDb
      );

      expect(result.isDuplicate).toBe(false);
      expect(result.activity.channel).toBe("MEETINGS");
      expect(result.activity.activityType).toBe("MEETING.HELD");
      expect(result.activity.subject).toBe("Q3 Business Review");
      expect(result.activity.content).toContain("Discussion on scaling database capacity");
      expect(result.activity.participants).toHaveLength(3);
    });

    it("normalizes and ingests WhatsApp activity", async () => {
      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "WHATSAPP",
          source: "META_WHATSAPP",
          externalId: "wamid_501",
          payload: {
            metaMessageId: "wamid_501",
            from: "+15558889999",
            to: "+15550001111",
            direction: "INBOUND",
            text: "Hi, can you share the security whitepaper?",
          },
        },
        mockDb
      );

      expect(result.isDuplicate).toBe(false);
      expect(result.activity.channel).toBe("WHATSAPP");
      expect(result.activity.activityType).toBe("WHATSAPP.RECEIVED");
      expect(result.activity.content).toBe("Hi, can you share the security whitepaper?");
      expect(result.activity.actor.phone).toBe("+15558889999");
    });
  });

  describe("Validation & Tenant Isolation", () => {
    it("throws an error if organizationId is missing", async () => {
      await expect(
        service.captureActivity({
          organizationId: "",
          channel: "EMAIL",
          payload: { from: "test@test.com", to: "sales@test.com", body: "Hello" },
        })
      ).rejects.toThrow("Organization ID is required");
    });

    it("throws an error if payload is missing or invalid", async () => {
      await expect(
        service.captureActivity({
          organizationId: orgId,
          channel: "EMAIL",
          payload: null as any,
        })
      ).rejects.toThrow("Payload is required");
    });

    it("throws an error for unsupported channel name", async () => {
      await expect(
        service.captureActivity({
          organizationId: orgId,
          channel: "CARRIER_PIGEON" as any,
          payload: { message: "Hello" },
        })
      ).rejects.toThrow("Unsupported activity channel");
    });

    it("rejects malformed email payload missing body", async () => {
      await expect(
        service.captureActivity(
          {
            organizationId: orgId,
            channel: "EMAIL",
            payload: { from: "test@test.com", to: "sales@test.com" }, // missing body
          },
          mockDb
        )
      ).rejects.toThrow();
    });

    it("verifies adapter registry supports all five canonical channels", () => {
      const supported = activityAdapterRegistry.getSupportedChannels();
      expect(supported).toContain("EMAIL");
      expect(supported).toContain("CALENDAR");
      expect(supported).toContain("CALLS");
      expect(supported).toContain("MEETINGS");
      expect(supported).toContain("WHATSAPP");
    });
  });
});
