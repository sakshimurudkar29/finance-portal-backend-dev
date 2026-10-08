import { prisma } from "../../src/lib/prisma";
import { GroundedOutreachService } from "../../src/services/sales/groundedOutreach.service";

jest.mock("../../src/lib/prisma", () => {
  return {
    prisma: {
      outreachDraft: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
      customer: { findFirst: jest.fn() },
      deal: { findFirst: jest.fn() },
      contact: { findFirst: jest.fn() },
      lead: { findFirst: jest.fn() },
      capturedActivity: { findMany: jest.fn() },
      meetingIntelligence: { findMany: jest.fn() },
      knowledge: { findMany: jest.fn() },
      emailTemplate: { findFirst: jest.fn() },
      whatsAppTemplate: { findFirst: jest.fn() },
      auditLog: { create: jest.fn() },
    },
  };
});

describe("BE-1 Sales Execution: Grounded Personalized Outreach Engine", () => {
  const orgA = "org_outreach_alpha";
  const orgB = "org_outreach_beta";
  const testUser = { id: "usr_rep_101", organizationId: orgA };

  let inMemoryDrafts: any[] = [];

  const mockCustomer = {
    id: "cust_cyber_01",
    organizationId: orgA,
    name: "Cyberdyne Systems",
    companyName: "Cyberdyne Systems",
    lifecycleState: "ACTIVE",
  };

  const mockActivities = [
    {
      id: "act_email_01",
      organizationId: orgA,
      channel: "EMAIL",
      activityType: "EMAIL_SENT",
      subject: "Security Architecture Review",
      occurredAt: new Date("2026-09-20T10:00:00Z"),
    },
  ];

  const mockMeetings = [
    {
      id: "meet_intel_01",
      organizationId: orgA,
      customerId: "cust_cyber_01",
      summary: "Executive discussion on cloud migration deadlines and security posture.",
      actionItems: [{ task: "Send compliance documentation and SLA agreement" }],
      risks: [{ description: "Q4 budget freeze" }],
      commitments: [],
    },
  ];

  const mockKnowledge = [
    {
      id: "know_soc2_01",
      organizationId: orgA,
      title: "Enterprise Compliance & SOC2",
      content: "All Zyoris platform deployments are SOC2 Type II and HIPAA compliant with 99.99% SLA.",
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    inMemoryDrafts = [];

    (prisma.customer.findFirst as jest.Mock).mockResolvedValue(mockCustomer);
    (prisma.capturedActivity.findMany as jest.Mock).mockResolvedValue(mockActivities);
    (prisma.meetingIntelligence.findMany as jest.Mock).mockResolvedValue(mockMeetings);
    (prisma.knowledge.findMany as jest.Mock).mockResolvedValue(mockKnowledge);

    (prisma.outreachDraft.create as jest.Mock).mockImplementation(async ({ data }) => {
      const d = { id: `draft_${Date.now()}_${Math.random()}`, createdAt: new Date(), ...data };
      inMemoryDrafts.push(d);
      return d;
    });

    (prisma.outreachDraft.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryDrafts.find((d) => {
          if (where.id && d.id !== where.id) return false;
          if (where.organizationId && d.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    (prisma.outreachDraft.findMany as jest.Mock).mockImplementation(async ({ where }) => {
      return inMemoryDrafts.filter((d) => {
        if (where.organizationId && d.organizationId !== where.organizationId) return false;
        if (where.status && d.status !== where.status) return false;
        return true;
      });
    });

    (prisma.outreachDraft.count as jest.Mock).mockImplementation(async () => inMemoryDrafts.length);

    (prisma.outreachDraft.update as jest.Mock).mockImplementation(async ({ where, data }) => {
      const d = inMemoryDrafts.find((x) => x.id === where.id);
      if (!d) throw new Error("Draft not found");
      Object.assign(d, data);
      return d;
    });
  });

  describe("Grounded Outreach Synthesis & Fact Verification", () => {
    it("generates draft strictly grounded in CRM facts, recent activity, and meeting briefs with citations", async () => {
      const draft = await GroundedOutreachService.generateOutreach(
        orgA,
        {
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_cyber_01",
          channel: "EMAIL",
          tone: "PROFESSIONAL",
          objective: "Follow up on compliance documentation request",
        },
        testUser.id
      );

      expect(draft).toBeDefined();
      expect(draft.status).toBe("DRAFT"); // Crucial: must never send autonomously!
      expect(draft.channel).toBe("EMAIL");
      expect(draft.subject).toBeTruthy();

      // Body must incorporate verified grounding facts
      expect(draft.body).toContain("Cyberdyne Systems");
      expect(draft.body).toContain("Security Architecture Review");
      expect(draft.body).toContain("compliance");

      // Must return verifiable citations
      const citations = draft.groundingMetadata as any[];
      expect(citations.length).toBeGreaterThan(0);

      const hasCrmCitation = citations.some((c) => c.source === "CRM");
      const hasActivityCitation = citations.some((c) => c.source === "ACTIVITY");
      const hasMeetingCitation = citations.some((c) => c.source === "MEETING_BRIEF");

      expect(hasCrmCitation).toBe(true);
      expect(hasActivityCitation).toBe(true);
      expect(hasMeetingCitation).toBe(true);
    });

    it("persists draft in DRAFT status and records audit event", async () => {
      const draft = await GroundedOutreachService.generateOutreach(
        orgA,
        {
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_cyber_01",
          channel: "WHATSAPP",
          tone: "PERSUASIVE",
        },
        testUser.id
      );

      expect(draft.status).toBe("DRAFT");
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "OUTREACH_DRAFT_GENERATED",
            organizationId: orgA,
          }),
        })
      );
    });

    it("rejects generation if target CRM entity is not found in organization", async () => {
      (prisma.customer.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(
        GroundedOutreachService.generateOutreach(orgA, {
          targetEntityType: "CUSTOMER",
          targetEntityId: "invalid_cust_id",
          channel: "EMAIL",
        })
      ).rejects.toThrow("Customer with ID invalid_cust_id not found");
    });
  });

  describe("Draft Lifecycle & Status Management", () => {
    let testDraft: any;

    beforeEach(async () => {
      testDraft = await GroundedOutreachService.generateOutreach(
        orgA,
        {
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_cyber_01",
          channel: "EMAIL",
        },
        testUser.id
      );
    });

    it("approves draft and records reviewer timestamp", async () => {
      const approved = await GroundedOutreachService.updateDraftStatus(
        testDraft.id,
        orgA,
        "APPROVED",
        testUser
      );

      expect(approved.status).toBe("APPROVED");
      expect(approved.approvedByUserId).toBe(testUser.id);
      expect(approved.approvedAt).toBeDefined();

      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "OUTREACH_DRAFT_APPROVED",
          }),
        })
      );
    });

    it("discards draft", async () => {
      const discarded = await GroundedOutreachService.updateDraftStatus(
        testDraft.id,
        orgA,
        "DISCARDED",
        testUser
      );

      expect(discarded.status).toBe("DISCARDED");
    });

    it("marks draft as SENT with sentAt timestamp", async () => {
      const sent = await GroundedOutreachService.updateDraftStatus(
        testDraft.id,
        orgA,
        "SENT",
        testUser
      );

      expect(sent.status).toBe("SENT");
      expect(sent.sentAt).toBeDefined();
    });
  });

  describe("Tenant Isolation Enforcement", () => {
    it("prevents cross-tenant draft access", async () => {
      const draft = await GroundedOutreachService.generateOutreach(
        orgA,
        {
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_cyber_01",
          channel: "EMAIL",
        },
        testUser.id
      );

      await expect(
        GroundedOutreachService.getDraftById(draft.id, orgB)
      ).rejects.toThrow("not found");
    });
  });
});
