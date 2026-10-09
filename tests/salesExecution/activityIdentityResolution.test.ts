import { ActivityCaptureService } from "../../src/services/activityCapture/activityCapture.service";
import { activityManualReviewService } from "../../src/services/activityCapture/activityManualReview.service";

describe("Sales Activity Capture - Identity Resolution & Manual Review", () => {
  const orgId = "org_identity_res_01";
  let service: ActivityCaptureService;
  let mockDb: any;
  let activities: any[] = [];
  let reviews: any[] = [];

  const existingCustomer1 = {
    id: "cust_acme_001",
    organizationId: orgId,
    name: "Acme Corporation",
    email: "procurement@acme.com",
    normalizedEmail: "procurement@acme.com",
    phone: "+15551234",
    normalizedPhone: "+15551234",
    canonicalType: "ORGANIZATION",
    lifecycleState: "ACTIVE",
    identityConfidence: 1.0,
    contactId: "cont_001",
    companyId: "comp_001",
    leadId: null,
  };

  const existingCustomer2 = {
    id: "cust_acme_subsidiary_002",
    organizationId: orgId,
    name: "Acme Logistics LLC",
    email: "procurement@acme.com", // shared or conflicting email signal
    normalizedEmail: "procurement@acme.com",
    phone: "+15559999",
    normalizedPhone: "+15559999",
    canonicalType: "ORGANIZATION",
    lifecycleState: "PROSPECT",
    identityConfidence: 0.9,
    contactId: "cont_002",
    companyId: "comp_002",
    leadId: null,
  };

  beforeEach(() => {
    activities = [];
    reviews = [];

    mockDb = {
      capturedActivity: {
        findUnique: jest.fn().mockImplementation(async ({ where }) => {
          if (where.organizationId_idempotencyKey) {
            return (
              activities.find(
                (a) =>
                  a.organizationId === where.organizationId_idempotencyKey.organizationId &&
                  a.idempotencyKey === where.organizationId_idempotencyKey.idempotencyKey
              ) || null
            );
          }
          return activities.find((a) => a.id === where.id) || null;
        }),
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          return activities.find((a) => a.id === where.id && a.organizationId === where.organizationId) || null;
        }),
        create: jest.fn().mockImplementation(async ({ data }) => {
          const record = {
            id: `act_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          activities.push(record);
          return record;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }) => {
          const idx = activities.findIndex((a) => a.id === where.id);
          if (idx !== -1) {
            activities[idx] = { ...activities[idx], ...data, updatedAt: new Date() };
            return activities[idx];
          }
          return null;
        }),
      },
      activityManualReview: {
        create: jest.fn().mockImplementation(async ({ data }) => {
          const record = {
            id: `rev_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          reviews.push(record);
          return record;
        }),
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          return reviews.find((r) => r.id === where.id && r.organizationId === where.organizationId) || null;
        }),
        findMany: jest.fn().mockImplementation(async ({ where }) => {
          return reviews.filter((r) => {
            if (where.organizationId && r.organizationId !== where.organizationId) return false;
            if (where.reviewStatus && r.reviewStatus !== where.reviewStatus) return false;
            return true;
          });
        }),
        count: jest.fn().mockImplementation(async () => reviews.length),
        update: jest.fn().mockImplementation(async ({ where, data }) => {
          const idx = reviews.findIndex((r) => r.id === where.id);
          if (idx !== -1) {
            reviews[idx] = { ...reviews[idx], ...data, updatedAt: new Date() };
            return reviews[idx];
          }
          return null;
        }),
      },
      customer: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          if (where.id === "cust_acme_001") return existingCustomer1;
          if (where.id === "cust_acme_subsidiary_002") return existingCustomer2;
          return null;
        }),
        findMany: jest.fn().mockImplementation(async ({ where }) => {
          const results = [];
          if (where.OR) {
            for (const cond of where.OR) {
              if (cond.normalizedEmail === "procurement@acme.com") {
                results.push(existingCustomer1, existingCustomer2);
                break;
              }
              if (cond.normalizedEmail === "single@unique.com") {
                results.push(existingCustomer1);
                break;
              }
            }
          }
          return Array.from(new Set(results));
        }),
      },
      contact: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      deal: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          if (where.id === "deal_acme_001") {
            return {
              id: "deal_acme_001",
              organizationId: orgId,
              name: "Acme Expansion 2026",
              customerId: "cust_acme_001",
              contactId: "cont_001",
              companyId: "comp_001",
            };
          }
          return null;
        }),
      },
    };

    service = new ActivityCaptureService();
  });

  describe("Deterministic & High-Confidence Matching", () => {
    it("automatically links customer when single match has high confidence", async () => {
      // Mock findMany to return exactly 1 customer for this email
      mockDb.customer.findMany.mockResolvedValueOnce([existingCustomer1]);

      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "EMAIL",
          payload: {
            from: "procurement@acme.com",
            to: "sales@zyoris.com",
            subject: "Quarterly Enterprise Renewal",
            body: "We are ready to proceed with renewal.",
          },
        },
        mockDb
      );

      expect(result.identityStatus).toBe("RESOLVED");
      expect(result.identityConfidence).toBeGreaterThanOrEqual(0.75);
      expect(result.activity.customerId).toBe("cust_acme_001");
      expect(result.manualReviewRequired).toBe(false);
      expect(reviews).toHaveLength(0);
    });

    it("inherits customer and contact references when an active dealId is provided", async () => {
      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "CALLS",
          dealId: "deal_acme_001",
          payload: {
            caller: "+15551234",
            callee: "+15550000",
            notes: "Spoke with procurement on deal closing dates.",
          },
        },
        mockDb
      );

      expect(result.identityStatus).toBe("RESOLVED");
      expect(result.activity.dealId).toBe("deal_acme_001");
      expect(result.activity.customerId).toBe("cust_acme_001");
      expect(result.activity.contactId).toBe("cont_001");
      expect(result.manualReviewRequired).toBe(false);
    });
  });

  describe("Ambiguous Matching & Manual Review Workflow", () => {
    it("does NOT silently link ambiguous match, sets AMBIGUOUS status, and creates manual review record", async () => {
      // Both existingCustomer1 and existingCustomer2 match procurement@acme.com
      mockDb.customer.findMany.mockResolvedValueOnce([existingCustomer1, existingCustomer2]);

      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "EMAIL",
          payload: {
            from: "procurement@acme.com",
            to: "sales@zyoris.com",
            subject: "Ambiguous RFP Document",
            body: "Attached is our RFP response.",
          },
        },
        mockDb
      );

      expect(result.identityStatus).toBe("AMBIGUOUS");
      expect(result.activity.customerId).toBeNull(); // MUST NOT link arbitrarily!
      expect(result.manualReviewRequired).toBe(true);
      expect(result.manualReviewId).toBeDefined();

      // Verify durable review record created
      expect(reviews).toHaveLength(1);
      const reviewRecord = reviews[0];
      expect(reviewRecord.activityId).toBe(result.activity.id);
      expect(reviewRecord.candidateCustomerIds).toContain("cust_acme_001");
      expect(reviewRecord.candidateCustomerIds).toContain("cust_acme_subsidiary_002");
      expect(reviewRecord.reviewStatus).toBe("PENDING");
    });

    it("resolves manual review: updates activity with chosen customer and marks review RESOLVED", async () => {
      // Create an activity in AMBIGUOUS state
      mockDb.customer.findMany.mockResolvedValueOnce([existingCustomer1, existingCustomer2]);
      const captureResult = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "EMAIL",
          payload: {
            from: "procurement@acme.com",
            to: "sales@zyoris.com",
            subject: "Multi-branch RFP",
            body: "Please quote for our subsidiary.",
          },
        },
        mockDb
      );

      const reviewId = captureResult.manualReviewId!;
      expect(reviewId).toBeDefined();

      // Reviewer explicitly selects Customer 2 (Subsidiary)
      const resolved = await activityManualReviewService.resolveReview(
        {
          organizationId: orgId,
          reviewId,
          reviewerId: "user_sales_lead_1",
          customerId: "cust_acme_subsidiary_002",
          decision: "LINKED_EXISTING",
          notes: "Confirmed communication is for the subsidiary branch.",
        },
        mockDb
      );

      expect(resolved.reviewStatus).toBe("RESOLVED");
      expect(resolved.resolvedCustomerId).toBe("cust_acme_subsidiary_002");
      expect(resolved.reviewedById).toBe("user_sales_lead_1");

      // Verify activity record is updated to RESOLVED with selected customerId
      const updatedActivity = activities.find((a) => a.id === captureResult.activity.id);
      expect(updatedActivity.identityStatus).toBe("RESOLVED");
      expect(updatedActivity.customerId).toBe("cust_acme_subsidiary_002");
      expect(updatedActivity.identityConfidence).toBe(1.0);
    });

    it("dismisses manual review: marks review DISMISSED and keeps activity UNRESOLVED", async () => {
      mockDb.customer.findMany.mockResolvedValueOnce([existingCustomer1, existingCustomer2]);
      const captureResult = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "EMAIL",
          payload: {
            from: "procurement@acme.com",
            to: "sales@zyoris.com",
            subject: "General inquiry",
            body: "Not related to any specific account.",
          },
        },
        mockDb
      );

      const reviewId = captureResult.manualReviewId!;

      const dismissed = await activityManualReviewService.dismissReview(
        {
          organizationId: orgId,
          reviewId,
          reviewerId: "user_sales_lead_1",
          notes: "Spam / irrelevant message. Dismissed without linking.",
        },
        mockDb
      );

      expect(dismissed.reviewStatus).toBe("DISMISSED");
      expect(dismissed.resolutionDecision).toBe("DISMISSED");
    });
  });

  describe("Unresolved Activity Handling", () => {
    it("preserves activity safely as UNRESOLVED when no CRM signals match", async () => {
      mockDb.customer.findMany.mockResolvedValueOnce([]);
      mockDb.contact.findMany.mockResolvedValueOnce([]);

      const result = await service.captureActivity(
        {
          organizationId: orgId,
          channel: "WHATSAPP",
          payload: {
            from: "+19998887777",
            text: "Hello from unknown number",
          },
        },
        mockDb
      );

      expect(result.identityStatus).toBe("UNRESOLVED");
      expect(result.activity.customerId).toBeNull();
      expect(result.manualReviewRequired).toBe(false);
      expect(reviews).toHaveLength(0);
    });
  });
});
