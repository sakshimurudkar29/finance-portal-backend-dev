import request from "supertest";
import { app } from "../../src/app";
import { signAccessToken } from "../../src/middleware/auth";
import { prisma } from "../../src/lib/prisma";
import { activityCaptureService } from "../../src/services/activityCapture/activityCapture.service";
import { activityManualReviewService } from "../../src/services/activityCapture/activityManualReview.service";
import { meetingPreparationService } from "../../src/services/sales/meetingPreparation.service";
import { meetingTranscriptService } from "../../src/services/sales/meetingTranscript.service";

jest.mock("../../src/lib/socket", () => ({
  initSocket: jest.fn(),
  getIO: () => ({
    to: jest.fn().mockReturnValue({ emit: jest.fn() }),
    emit: jest.fn(),
  }),
}));

describe("Sales Execution REST APIs Integration & Tenant Isolation", () => {
  const orgAlpha = "org_sales_api_alpha";
  const orgBeta = "org_sales_api_beta";

  const tokenAlpha = signAccessToken({
    userId: "user_sales_alpha",
    role: "ADMIN",
    organizationId: orgAlpha,
  });

  const tokenNoOrg = signAccessToken({
    userId: "user_no_org",
    role: "ADMIN",
    organizationId: null as any,
  });

  beforeEach(() => {
    jest.clearAllMocks();

    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      if (where.id === "user_sales_alpha") {
        return {
          id: "user_sales_alpha",
          isActive: true,
          isSuspended: false,
          organizationId: orgAlpha,
          role: "ADMIN",
          email: "admin@alpha.com",
        } as any;
      }
      if (where.id === "user_no_org") {
        return {
          id: "user_no_org",
          isActive: true,
          isSuspended: false,
          organizationId: null,
          role: "ADMIN",
          email: "noorg@alpha.com",
        } as any;
      }
      return null;
    });

    jest.spyOn(prisma.organization, "findFirst").mockResolvedValue(null);
  });

  describe("Authentication & Organization Isolation Middleware", () => {
    it("rejects unauthenticated requests with 401", async () => {
      const res = await request(app).get("/api/sales/activities");
      expect(res.status).toBe(401);
    });

    it("rejects requests missing organization context with 403", async () => {
      const res = await request(app)
        .get("/api/sales/activities")
        .set("Authorization", `Bearer ${tokenNoOrg}`);
      expect(res.status).toBe(403);
    });
  });

  describe("POST /api/sales/activities and POST /api/sales/activities/:channel", () => {
    it("captures activity via POST /api/sales/activities", async () => {
      jest.spyOn(activityCaptureService, "captureActivity").mockResolvedValueOnce({
        activity: { id: "act_101", channel: "EMAIL" } as any,
        isDuplicate: false,
        duplicateStatus: "UNIQUE",
        identityStatus: "RESOLVED",
      });

      const res = await request(app)
        .post("/api/sales/activities")
        .set("Authorization", `Bearer ${tokenAlpha}`)
        .send({
          channel: "EMAIL",
          source: "GMAIL",
          payload: {
            from: "lead@client.com",
            to: "sales@alpha.com",
            subject: "Pricing Inquiry",
            body: "Interested in the enterprise tier.",
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.activity.id).toBe("act_101");
      expect(activityCaptureService.captureActivity).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: orgAlpha, channel: "EMAIL" })
      );
    });

    it("captures activity via POST /api/sales/activities/:channel", async () => {
      jest.spyOn(activityCaptureService, "captureActivity").mockResolvedValueOnce({
        activity: { id: "act_102", channel: "CALLS" } as any,
        isDuplicate: false,
        duplicateStatus: "UNIQUE",
        identityStatus: "RESOLVED",
      });

      const res = await request(app)
        .post("/api/sales/activities/calls")
        .set("Authorization", `Bearer ${tokenAlpha}`)
        .send({
          caller: "+15550001111",
          callee: "+15552223333",
          direction: "INBOUND",
          duration: 120,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.activity.id).toBe("act_102");
    });
  });

  describe("GET /api/sales/activities and GET /api/sales/activities/:id", () => {
    it("lists activities scoped to organization", async () => {
      jest.spyOn(activityCaptureService, "listActivities").mockResolvedValueOnce({
        data: [{ id: "act_1" }, { id: "act_2" }] as any,
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      });

      const res = await request(app)
        .get("/api/sales/activities?channel=EMAIL")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(activityCaptureService.listActivities).toHaveBeenCalledWith(
        orgAlpha,
        expect.objectContaining({ channel: "EMAIL" })
      );
    });

    it("retrieves activity by ID scoped to organization", async () => {
      jest.spyOn(activityCaptureService, "getActivityById").mockResolvedValueOnce({
        id: "act_1",
        organizationId: orgAlpha,
        channel: "EMAIL",
      } as any);

      const res = await request(app)
        .get("/api/sales/activities/act_1")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe("act_1");
      expect(activityCaptureService.getActivityById).toHaveBeenCalledWith(orgAlpha, "act_1");
    });
  });

  describe("Manual Review Endpoints", () => {
    it("GET /api/sales/activities/reviews returns review list", async () => {
      jest.spyOn(activityManualReviewService, "listReviews").mockResolvedValueOnce({
        data: [{ id: "rev_1", status: "PENDING" }] as any,
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });

      const res = await request(app)
        .get("/api/sales/activities/reviews")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });

    it("POST /api/sales/activities/reviews/:id/resolve resolves review", async () => {
      jest.spyOn(activityManualReviewService, "resolveReview").mockResolvedValueOnce({
        id: "rev_1",
        status: "RESOLVED",
        resolvedCustomerId: "cust_chosen",
      } as any);

      const res = await request(app)
        .post("/api/sales/activities/reviews/rev_1/resolve")
        .set("Authorization", `Bearer ${tokenAlpha}`)
        .send({
          customerId: "cust_chosen",
          notes: "Confirmed client email match.",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("RESOLVED");
    });

    it("POST /api/sales/activities/reviews/:id/dismiss dismisses review", async () => {
      jest.spyOn(activityManualReviewService, "dismissReview").mockResolvedValueOnce({
        id: "rev_1",
        status: "DISMISSED",
      } as any);

      const res = await request(app)
        .post("/api/sales/activities/reviews/rev_1/dismiss")
        .set("Authorization", `Bearer ${tokenAlpha}`)
        .send({ notes: "Not a valid prospect." });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("DISMISSED");
    });
  });

  describe("Meeting Intelligence Endpoints", () => {
    it("GET /api/sales/meetings/:id/prep returns grounded prep brief", async () => {
      jest.spyOn(meetingPreparationService, "prepareMeeting").mockResolvedValueOnce({
        meetingId: "meet_100",
        brief: {
          accountSummary: { customerName: "Acme Corp" },
          keyStakeholders: [],
          activeDeals: [],
          openRisks: [],
          recentActivities: [],
          pastCommitments: [],
          suggestedTalkingPoints: [],
          suggestedQuestions: [],
        },
      } as any);

      const res = await request(app)
        .get("/api/sales/meetings/meet_100/prep")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.data.brief.accountSummary.customerName).toBe("Acme Corp");
    });

    it("POST /api/sales/meetings/transcript processes transcript", async () => {
      jest.spyOn(meetingTranscriptService, "processTranscript").mockResolvedValueOnce({
        id: "intel_100",
        meetingId: "meet_100",
        processingStatus: "COMPLETED",
        summary: "Executive review summary",
      } as any);

      const res = await request(app)
        .post("/api/sales/meetings/transcript")
        .set("Authorization", `Bearer ${tokenAlpha}`)
        .send({
          meetingId: "meet_100",
          transcript: "Speaker A: Let's finalize the contract terms.\nSpeaker B: Agreed, sending revision tomorrow.",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.processingStatus).toBe("COMPLETED");
    });

    it("GET /api/sales/meetings/:id/intelligence returns structured intelligence", async () => {
      jest.spyOn(meetingTranscriptService, "getIntelligenceById").mockResolvedValueOnce({
        id: "intel_100",
        processingStatus: "COMPLETED",
        summary: "Executive review summary",
      } as any);

      const res = await request(app)
        .get("/api/sales/meetings/meet_100/intelligence")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe("intel_100");
    });
  });
});
