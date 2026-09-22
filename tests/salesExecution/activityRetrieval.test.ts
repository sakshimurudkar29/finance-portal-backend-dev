import { ActivityCaptureService } from "../../src/services/activityCapture/activityCapture.service";

describe("Sales Activity Capture - Activity Retrieval & Tenant Scoping", () => {
  const orgA = "org_retrieval_tenant_A";
  const orgB = "org_retrieval_tenant_B";

  let service: ActivityCaptureService;
  let mockDb: any;
  let mockActivities: any[] = [];

  beforeEach(() => {
    mockActivities = [
      {
        id: "act_001",
        organizationId: orgA,
        channel: "EMAIL",
        activityType: "EMAIL.RECEIVED",
        source: "GMAIL",
        customerId: "cust_A_1",
        dealId: "deal_A_1",
        contactId: "cont_A_1",
        subject: "Contract discussion",
        occurredAt: new Date("2026-09-01T10:00:00Z"),
        createdAt: new Date("2026-09-01T10:00:00Z"),
      },
      {
        id: "act_002",
        organizationId: orgA,
        channel: "CALLS",
        activityType: "CALL.LOGGED",
        source: "CALLS",
        customerId: "cust_A_1",
        dealId: "deal_A_2",
        contactId: null,
        subject: "Outbound call to procurement",
        occurredAt: new Date("2026-09-05T14:30:00Z"),
        createdAt: new Date("2026-09-05T14:30:00Z"),
      },
      {
        id: "act_003",
        organizationId: orgA,
        channel: "WHATSAPP",
        activityType: "WHATSAPP.RECEIVED",
        source: "META_WHATSAPP",
        customerId: "cust_A_2",
        dealId: null,
        contactId: null,
        subject: "WhatsApp message",
        occurredAt: new Date("2026-09-10T08:15:00Z"),
        createdAt: new Date("2026-09-10T08:15:00Z"),
      },
      // Belongs to Org B (different tenant)
      {
        id: "act_B_001",
        organizationId: orgB,
        channel: "EMAIL",
        activityType: "EMAIL.RECEIVED",
        source: "GMAIL",
        customerId: "cust_B_1",
        dealId: null,
        contactId: null,
        subject: "Confidential Org B communication",
        occurredAt: new Date("2026-09-02T11:00:00Z"),
        createdAt: new Date("2026-09-02T11:00:00Z"),
      },
    ];

    mockDb = {
      capturedActivity: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          return (
            mockActivities.find((a) => {
              if (where.id && a.id !== where.id) return false;
              if (where.organizationId && a.organizationId !== where.organizationId) return false;
              return true;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where, skip = 0, take = 20 }) => {
          const filtered = mockActivities.filter((a) => {
            if (where.organizationId && a.organizationId !== where.organizationId) return false;
            if (where.channel && a.channel !== where.channel) return false;
            if (where.customerId && a.customerId !== where.customerId) return false;
            if (where.dealId && a.dealId !== where.dealId) return false;
            if (where.occurredAt?.gte && a.occurredAt < where.occurredAt.gte) return false;
            if (where.occurredAt?.lte && a.occurredAt > where.occurredAt.lte) return false;
            return true;
          });
          return filtered.slice(skip, skip + take);
        }),
        count: jest.fn().mockImplementation(async ({ where }) => {
          return mockActivities.filter((a) => {
            if (where.organizationId && a.organizationId !== where.organizationId) return false;
            if (where.channel && a.channel !== where.channel) return false;
            if (where.customerId && a.customerId !== where.customerId) return false;
            if (where.dealId && a.dealId !== where.dealId) return false;
            if (where.occurredAt?.gte && a.occurredAt < where.occurredAt.gte) return false;
            if (where.occurredAt?.lte && a.occurredAt > where.occurredAt.lte) return false;
            return true;
          }).length;
        }),
      },
    };

    service = new ActivityCaptureService();
  });

  describe("Single Activity Retrieval", () => {
    it("retrieves activity by ID within tenant", async () => {
      const activity = await service.getActivityById(orgA, "act_001", mockDb);
      expect(activity).toBeDefined();
      expect(activity.id).toBe("act_001");
      expect(activity.organizationId).toBe(orgA);
      expect(activity.channel).toBe("EMAIL");
    });

    it("throws 404 if activity does not exist", async () => {
      await expect(service.getActivityById(orgA, "non_existent_id", mockDb)).rejects.toThrow("not found");
    });

    it("enforces tenant isolation: user from Org A cannot retrieve activity belonging to Org B", async () => {
      await expect(service.getActivityById(orgA, "act_B_001", mockDb)).rejects.toThrow("not found");
    });
  });

  describe("Filtered Listing & Pagination", () => {
    it("lists activities filtered by channel", async () => {
      const result = await service.listActivities(orgA, { channel: "EMAIL" }, mockDb);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe("act_001");
      expect(result.pagination.total).toBe(1);
    });

    it("lists activities filtered by customerId", async () => {
      const result = await service.listActivities(orgA, { customerId: "cust_A_1" }, mockDb);
      expect(result.data).toHaveLength(2);
      expect(result.data.map((d: any) => d.id)).toEqual(["act_001", "act_002"]);
      expect(result.pagination.total).toBe(2);
    });

    it("lists activities filtered by dealId", async () => {
      const result = await service.listActivities(orgA, { dealId: "deal_A_2" }, mockDb);
      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe("act_002");
    });

    it("lists activities filtered by date range", async () => {
      const result = await service.listActivities(
        orgA,
        {
          fromDate: "2026-09-04T00:00:00Z",
          toDate: "2026-09-08T00:00:00Z",
        },
        mockDb
      );
      expect(result.data).toHaveLength(1);
      expect(result.data[0].id).toBe("act_002");
    });

    it("paginates activities correctly", async () => {
      const page1 = await service.listActivities(orgA, { page: 1, limit: 2 }, mockDb);
      expect(page1.data).toHaveLength(2);
      expect(page1.pagination.total).toBe(3);
      expect(page1.pagination.totalPages).toBe(2);

      const page2 = await service.listActivities(orgA, { page: 2, limit: 2 }, mockDb);
      expect(page2.data).toHaveLength(1);
    });

    it("never returns activities belonging to other organizations", async () => {
      const result = await service.listActivities(orgA, {}, mockDb);
      const bActivities = result.data.filter((a: any) => a.organizationId === orgB);
      expect(bActivities).toHaveLength(0);
      expect(result.pagination.total).toBe(3);
    });
  });
});
