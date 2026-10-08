import { MeetingPreparationService } from "../../src/services/sales/meetingPreparation.service";
import { MeetingTranscriptService } from "../../src/services/sales/meetingTranscript.service";

describe("Meeting Preparation & Transcript Intelligence", () => {
  const orgId = "org_meeting_prep_01";
  let prepService: MeetingPreparationService;
  let transcriptService: MeetingTranscriptService;
  let mockDb: any;
  let intelligences: any[] = [];
  let meetings: any[] = [];

  const sampleDeal = {
    id: "deal_cloud_migration_101",
    organizationId: orgId,
    name: "Enterprise Cloud Migration",
    stage: "HOT",
    amount: 150000,
    currency: "USD",
    closeDate: new Date("2026-10-31"),
    company: {
      id: "comp_globex_1",
      name: "Globex Corporation",
      industry: "Cloud Infrastructure",
      website: "https://globex.io",
    },
    contact: {
      id: "cont_hank_1",
      name: "Hank Scorpio",
      position: "VP of Engineering",
      email: "hank@globex.io",
      phone: "+15554321",
    },
    customer: {
      id: "cust_globex_1",
      name: "Globex Corporation",
      email: "hank@globex.io",
      phone: "+15554321",
      lifecycleState: "ACTIVE",
    },
  };

  const samplePriorIntelligence = {
    id: "intel_prev_001",
    organizationId: orgId,
    dealId: "deal_cloud_migration_101",
    status: "COMPLETED",
    summary: "Previous architecture alignment discussion.",
    commitments: [
      {
        description: "Deliver SOC2 Type II compliance report",
        status: "COMPLETED",
        owner: "Security Lead",
        confidence: 0.95,
      },
    ],
    actionItems: [
      {
        task: "Provide sandbox environment credentials",
        assignee: "Solutions Architect",
        dueDate: "2026-09-28",
        confidence: 0.9,
      },
    ],
    risks: [
      {
        type: "TIMELINE",
        severity: "MEDIUM",
        description: "Client procurement review requires 3 weeks.",
      },
    ],
    createdAt: new Date("2026-09-15"),
  };

  beforeEach(() => {
    intelligences = [samplePriorIntelligence];
    meetings = [
      {
        id: "meet_quarterly_sync_001",
        organizationId: orgId,
        title: "Globex Q3 Strategy Review",
        startTime: new Date("2026-09-25T14:00:00Z"),
        endTime: new Date("2026-09-25T15:00:00Z"),
        dealId: "deal_cloud_migration_101",
        contactId: "cont_hank_1",
        meetingAttendees: [{ email: "hank@globex.io" }],
        transcript: null,
        aiSummary: null,
      },
    ];

    mockDb = {
      meeting: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          return meetings.find((m) => m.id === where.id && m.organizationId === where.organizationId) || null;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }) => {
          const idx = meetings.findIndex((m) => m.id === where.id);
          if (idx !== -1) {
            meetings[idx] = { ...meetings[idx], ...data };
            return meetings[idx];
          }
          return null;
        }),
      },
      deal: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          if (where.id === "deal_cloud_migration_101" && where.organizationId === orgId) {
            return sampleDeal;
          }
          return null;
        }),
      },
      customer: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          if (where.id === "cust_globex_1" && where.organizationId === orgId) {
            return sampleDeal.customer;
          }
          return null;
        }),
      },
      contact: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          if (where.id === "cont_hank_1" && where.organizationId === orgId) {
            return sampleDeal.contact;
          }
          return null;
        }),
      },
      capturedActivity: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "act_rec_1",
            channel: "EMAIL",
            activityType: "EMAIL.RECEIVED",
            subject: "Security questionnaire complete",
            occurredAt: new Date("2026-09-18"),
          },
        ]),
      },
      meetingIntelligence: {
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          return (
            intelligences.find((i) => {
              if (where.organizationId && i.organizationId !== where.organizationId) return false;
              if (where.id && i.id !== where.id) return false;
              if (where.meetingId && i.meetingId !== where.meetingId) return false;
              if (where.activityId && i.activityId !== where.activityId) return false;
              return true;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where }) => {
          return intelligences.filter((i) => i.organizationId === where.organizationId);
        }),
        create: jest.fn().mockImplementation(async ({ data }) => {
          const record = {
            id: `intel_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          intelligences.push(record);
          return record;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }) => {
          const idx = intelligences.findIndex((i) => i.id === where.id);
          if (idx !== -1) {
            intelligences[idx] = { ...intelligences[idx], ...data, updatedAt: new Date() };
            return intelligences[idx];
          }
          return null;
        }),
      },
    };

    prepService = new MeetingPreparationService();
    transcriptService = new MeetingTranscriptService();
  });

  describe("Meeting Preparation Brief", () => {
    it("aggregates verified CRM facts across deals, stakeholders, and commitments", async () => {
      const brief = await prepService.prepareMeeting(
        {
          organizationId: orgId,
          meetingId: "meet_quarterly_sync_001",
        },
        mockDb
      );

      // Meeting Context
      expect(brief.meetingContext.title).toBe("Globex Q3 Strategy Review");
      expect(brief.meetingContext.account?.name).toBe("Globex Corporation");
      expect(brief.meetingContext.deal?.name).toBe("Enterprise Cloud Migration");
      expect(brief.meetingContext.deal?.stage).toBe("HOT");
      expect(brief.meetingContext.stakeholders).toHaveLength(1);
      expect(brief.meetingContext.stakeholders[0].name).toBe("Hank Scorpio");

      // Grounded Facts
      expect(brief.observedFacts.recentActivities).toHaveLength(1);
      expect(brief.observedFacts.previousCommitments).toHaveLength(1);
      expect(brief.observedFacts.previousCommitments[0].description).toBe(
        "Deliver SOC2 Type II compliance report"
      );
      expect(brief.observedFacts.openActionItems).toHaveLength(1);
      expect(brief.observedFacts.openActionItems[0].task).toBe(
        "Provide sandbox environment credentials"
      );
      expect(brief.observedFacts.knownRisks).toHaveLength(1);

      // Derived Context & Recommendations
      expect(brief.derivedContext.dealHealth).toBe("STRONG"); // Deal is HOT
      expect(brief.recommendations.suggestedAgenda.length).toBeGreaterThan(0);
      expect(brief.recommendations.openQuestions.length).toBeGreaterThan(0);
    });

    it("handles missing CRM data cleanly without fabricating records", async () => {
      const brief = await prepService.prepareMeeting(
        {
          organizationId: orgId,
          meetingTitle: "First Touch Exploration",
        },
        mockDb
      );

      expect(brief.meetingContext.title).toBe("First Touch Exploration");
      expect(brief.meetingContext.account).toBeNull();
      expect(brief.meetingContext.deal).toBeNull();
      expect(brief.meetingContext.customer).toBeNull();
      expect(brief.observedFacts.recentActivities).toHaveLength(1);
    });
  });

  describe("Transcript Intelligence Processing Pipeline", () => {
    const validTranscript = `
Speaker 1 (Hank): Thanks for joining today. We have reviewed the proposal for $150k.
Speaker 2 (Rep): Great to hear. Do you have any concerns regarding the pricing?
Speaker 1 (Hank): The pricing is a bit high compared to our budget, but we really need the Single Sign-On (SSO) security feature.
Speaker 2 (Rep): Understood. We can bundle SSO at no additional cost if you can commit to a 2-year agreement.
Speaker 1 (Hank): That sounds fair. We will do an executive review by Friday. Please send us the updated agreement.
Speaker 2 (Rep): I will send the revised contract and follow up tomorrow.
`;

    it("processes transcript and transitions through lifecycle states into structured intelligence", async () => {
      const result = await transcriptService.processTranscript(
        {
          organizationId: orgId,
          transcript: validTranscript,
          meetingId: "meet_quarterly_sync_001",
          dealId: "deal_cloud_migration_101",
        },
        mockDb
      );

      expect(result.status).toBe("COMPLETED");
      expect(result.summary).toBeDefined();
      expect(result.summary?.length).toBeGreaterThan(0);

      // Action items
      expect(result.actionItems.length).toBeGreaterThan(0);
      expect(result.actionItems[0]).toHaveProperty("task");
      expect(result.actionItems[0]).toHaveProperty("confidence");

      // Commitments
      expect(result.commitments.length).toBeGreaterThan(0);
      expect(result.commitments[0]).toHaveProperty("description");
      expect(result.commitments[0]).toHaveProperty("status");

      // Objections
      expect(result.objections.length).toBeGreaterThan(0);
      expect(result.objections[0]).toHaveProperty("objection");
      expect(result.objections[0]).toHaveProperty("objectionType");

      // Requirements
      expect(result.requirements.length).toBeGreaterThan(0);
      expect(result.requirements[0]).toHaveProperty("requirement");
      expect(result.requirements[0]).toHaveProperty("status");

      // Model metadata
      expect(result.modelMetadata).toBeDefined();
      expect(result.processedAt).toBeDefined();

      // Parent meeting was updated
      const updatedMeeting = meetings.find((m) => m.id === "meet_quarterly_sync_001");
      expect(updatedMeeting.transcript).toBe(validTranscript);
      expect(updatedMeeting.aiSummary).toBe(result.summary);
    });

    it("rejects transcript that is too short", async () => {
      await expect(
        transcriptService.processTranscript(
          {
            organizationId: orgId,
            transcript: "Too short",
          },
          mockDb
        )
      ).rejects.toThrow();
    });

    it("handles processing failure safely by transitioning to FAILED state without corrupting CRM", async () => {
      // Mock extractStructuredIntelligenceWithAi to throw
      const brokenService = new MeetingTranscriptService();
      jest
        .spyOn(brokenService as any, "extractStructuredIntelligenceWithAi")
        .mockRejectedValueOnce(new Error("LLM Rate Limit / Malformed JSON"));

      const result = await brokenService.processTranscript(
        {
          organizationId: orgId,
          transcript: "Valid transcript text that will trigger simulated failure in extraction step.",
        },
        mockDb
      );

      expect(result.status).toBe("FAILED");
      expect(result.errorMessage).toContain("LLM Rate Limit / Malformed JSON");
      expect(result.summary).toBeNull();
    });

    it("retrieves existing meeting intelligence by meeting ID", async () => {
      const retrieved = await transcriptService.getIntelligenceById(
        orgId,
        "intel_prev_001",
        mockDb
      );

      expect(retrieved).toBeDefined();
      expect(retrieved.id).toBe("intel_prev_001");
      expect(retrieved.status).toBe("COMPLETED");
    });
  });
});
