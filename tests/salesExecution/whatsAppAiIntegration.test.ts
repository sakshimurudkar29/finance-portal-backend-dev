/// <reference types="jest" />
import { ActivityCaptureService } from "../../src/services/activityCapture/activityCapture.service";
import { WhatsAppAiContextService } from "../../src/services/ai/whatsAppAiContext.service";
import { MeetingPreparationService } from "../../src/services/sales/meetingPreparation.service";
import { MeetingIntelligenceService } from "../../src/services/salesExecution/meetingIntelligence.service";
import { Customer360ContextService } from "../../src/services/ai/customer360Context.service";
import { modelRouter } from "../../src/services/ai/core/modelRouter";
import { groq } from "../../src/lib/groq";
import { prisma } from "../../src/lib/prisma";

jest.mock("../../src/services/leadSignalEvent.service", () => ({
  publishActivitySignal: jest.fn().mockResolvedValue(null),
}));

describe("WhatsApp AI Integration Across Zyoris (Meta Cloud API)", () => {
  const orgA = "org_tenant_alpha";
  const orgB = "org_tenant_beta";

  let activityService: ActivityCaptureService;
  let waContextService: WhatsAppAiContextService;
  let meetingPrepService: MeetingPreparationService;
  let customer360Service: Customer360ContextService;

  let createdActivities: any[];
  let conversationsStore: any[];
  let customersStore: any[];
  let contactsStore: any[];
  let leadsStore: any[];
  let dealsStore: any[];
  let meetingsStore: any[];
  let mockDb: any;

  beforeEach(() => {
    activityService = new ActivityCaptureService();
    waContextService = new WhatsAppAiContextService();
    meetingPrepService = new MeetingPreparationService();
    customer360Service = new Customer360ContextService();

    createdActivities = [];

    leadsStore = [
      {
        id: "lead_alpha_1",
        organizationId: orgA,
        name: "Aarav Sharma",
        company: "Apex Infra",
        email: "aarav@apexinfra.in",
        phone: "919876543210",
        status: "QUALIFIED",
      },
      {
        id: "lead_beta_1",
        organizationId: orgB,
        name: "Beta Secret Lead",
        company: "Beta Corp",
        email: "secret@betacorp.io",
        phone: "919999988888",
        status: "HOT",
      },
    ];

    contactsStore = [
      {
        id: "contact_alpha_1",
        organizationId: orgA,
        name: "Aarav Sharma",
        position: "Director of Procurement",
        email: "aarav@apexinfra.in",
        phone: "+919876543210",
        company: {
          id: "comp_alpha_1",
          name: "Apex Infra",
          industry: "Real Estate & Infrastructure",
          website: "https://apexinfra.in",
        },
      },
    ];

    customersStore = [
      {
        id: "cust_alpha_1",
        organizationId: orgA,
        name: "Apex Infra",
        email: "aarav@apexinfra.in",
        normalizedEmail: "aarav@apexinfra.in",
        phone: "+919876543210",
        normalizedPhone: "+919876543210",
        lifecycleState: "ACTIVE",
        companyId: "comp_alpha_1",
        contactId: "contact_alpha_1",
        leadId: "lead_alpha_1",
        company: {
          id: "comp_alpha_1",
          name: "Apex Infra",
          industry: "Real Estate & Infrastructure",
        },
        contact: contactsStore[0],
        lead: leadsStore[0],
      },
      {
        id: "cust_beta_1",
        organizationId: orgB,
        name: "Beta Restricted Account",
        email: "secret@betacorp.io",
        phone: "+919999988888",
        normalizedPhone: "+919999988888",
        lifecycleState: "ACTIVE",
      },
    ];

    dealsStore = [
      {
        id: "deal_alpha_1",
        organizationId: orgA,
        name: "Apex Enterprise CRM Rollout",
        stage: "HOT",
        amount: 85000,
        currency: "USD",
        closeDate: new Date("2026-12-15T00:00:00Z"),
        customerId: "cust_alpha_1",
        contactId: "contact_alpha_1",
        leadId: "lead_alpha_1",
        company: {
          id: "comp_alpha_1",
          name: "Apex Infra",
          industry: "Real Estate & Infrastructure",
          website: "https://apexinfra.in",
        },
        contact: contactsStore[0],
        customer: customersStore[0],
      },
    ];

    meetingsStore = [
      {
        id: "meet_alpha_1",
        organizationId: orgA,
        title: "Apex Commercial Finalization",
        startTime: new Date("2026-10-15T10:00:00Z"),
        endTime: new Date("2026-10-15T11:00:00Z"),
        dealId: "deal_alpha_1",
        contactId: "contact_alpha_1",
        leadId: "lead_alpha_1",
        meetingAttendees: [{ email: "aarav@apexinfra.in" }],
      },
    ];

    conversationsStore = [
      {
        id: "wa_conv_alpha_1",
        organizationId: orgA,
        phoneNumber: "919876543210",
        customerName: "Aarav Sharma",
        leadId: "lead_alpha_1",
        contactId: "contact_alpha_1",
        dealId: "deal_alpha_1",
        labels: ["VIP", "Pricing"],
        updatedAt: new Date("2026-10-10T09:05:00Z"),
        messages: [
          {
            id: "wa_msg_3",
            conversationId: "wa_conv_alpha_1",
            direction: "INBOUND",
            message: "",
            mediaType: "DOCUMENT",
            mediaCaption: "Signed_NDA_Apex.pdf",
            metaId: "wamid.alpha_003",
            createdAt: new Date("2026-10-10T09:05:00Z"),
          },
          {
            id: "wa_msg_2",
            conversationId: "wa_conv_alpha_1",
            direction: "OUTBOUND",
            message: "We have shared the enterprise tier pricing breakdown.",
            mediaType: null,
            metaId: "wamid.alpha_002",
            createdAt: new Date("2026-10-10T09:02:00Z"),
          },
          {
            id: "wa_msg_1",
            conversationId: "wa_conv_alpha_1",
            direction: "INBOUND",
            message: "Can we review the 200-seat enterprise quote before Friday's meeting?",
            mediaType: null,
            metaId: "wamid.alpha_001",
            createdAt: new Date("2026-10-10T09:00:00Z"),
          },
        ],
      },
      {
        id: "wa_conv_beta_1",
        organizationId: orgB,
        phoneNumber: "919999988888",
        customerName: "Beta Secret Lead",
        leadId: "lead_beta_1",
        contactId: null,
        dealId: null,
        labels: [],
        updatedAt: new Date("2026-10-10T10:00:00Z"),
        messages: [
          {
            id: "wa_msg_beta_1",
            conversationId: "wa_conv_beta_1",
            direction: "INBOUND",
            message: "CONFIDENTIAL BETA TENANT MESSAGE - DO NOT LEAK",
            mediaType: null,
            metaId: "wamid.beta_999",
            createdAt: new Date("2026-10-10T10:00:00Z"),
          },
        ],
      },
    ];

    mockDb = {
      capturedActivity: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where.id) {
            return createdActivities.find((a) => a.id === where.id) || null;
          }
          if (where.organizationId_idempotencyKey) {
            return (
              createdActivities.find(
                (a) =>
                  a.organizationId === where.organizationId_idempotencyKey.organizationId &&
                  a.idempotencyKey === where.organizationId_idempotencyKey.idempotencyKey
              ) || null
            );
          }
          return null;
        }),
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          return (
            createdActivities.find((a) => {
              if (where.organizationId && a.organizationId !== where.organizationId) return false;
              if (where.idempotencyKey && a.idempotencyKey === where.idempotencyKey) return true;
              if (where.externalId && a.externalId === where.externalId) return true;
              if (where.fingerprint && a.fingerprint === where.fingerprint) return true;
              return false;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return createdActivities.filter((a) => a.organizationId === where.organizationId);
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const record = {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          createdActivities.push(record);
          return record;
        }),
      },
      activityManualReview: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: `rev_${Date.now()}`,
          ...data,
        })),
      },
      customer: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          return (
            customersStore.find((c) => {
              if (where.id && c.id !== where.id) return false;
              if (where.organizationId && c.organizationId !== where.organizationId) return false;
              return true;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return customersStore.filter((c) => !where?.organizationId || c.organizationId === where.organizationId);
        }),
      },
      contact: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          return (
            contactsStore.find((c) => {
              if (where.id && c.id !== where.id) return false;
              if (where.organizationId && c.organizationId !== where.organizationId) return false;
              return true;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return contactsStore.filter((c) => !where?.organizationId || c.organizationId === where.organizationId);
        }),
      },
      lead: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          return (
            leadsStore.find((l) => {
              if (where.id && l.id !== where.id) return false;
              if (where.organizationId && l.organizationId !== where.organizationId) return false;
              return true;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return leadsStore.filter((l) => !where?.organizationId || l.organizationId === where.organizationId);
        }),
      },
      deal: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          return (
            dealsStore.find((d) => {
              if (where.id && d.id !== where.id) return false;
              if (where.organizationId && d.organizationId !== where.organizationId) return false;
              return true;
            }) || null
          );
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return dealsStore.filter((d) => !where?.organizationId || d.organizationId === where.organizationId);
        }),
      },
      meeting: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          return (
            meetingsStore.find(
              (m) => m.id === where.id && m.organizationId === where.organizationId
            ) || null
          );
        }),
      },
      meetingIntelligence: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      whatsAppConversation: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return conversationsStore.filter((c) => {
            if (where.organizationId && c.organizationId !== where.organizationId) {
              return false;
            }
            if (Array.isArray(where.OR) && where.OR.length > 0) {
              return where.OR.some((cond: any) => {
                if (cond.id && c.id === cond.id) return true;
                if (cond.leadId && c.leadId === cond.leadId) return true;
                if (cond.contactId && c.contactId === cond.contactId) return true;
                if (cond.dealId && c.dealId === cond.dealId) return true;
                if (cond.phoneNumber) {
                  if (typeof cond.phoneNumber === "string" && c.phoneNumber === cond.phoneNumber) {
                    return true;
                  }
                  if (Array.isArray(cond.phoneNumber.in) && cond.phoneNumber.in.includes(c.phoneNumber)) {
                    return true;
                  }
                }
                return false;
              });
            }
            return true;
          });
        }),
      },
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("1. ActivityCapture Integration & Deduplication", () => {
    it("captures and normalizes inbound Meta WhatsApp messages with entity linkage", async () => {
      const result = await activityService.captureActivity(
        {
          organizationId: orgA,
          channel: "WHATSAPP",
          source: "META_WHATSAPP",
          externalId: "wamid.alpha_001",
          leadId: "lead_alpha_1",
          contactId: "contact_alpha_1",
          dealId: "deal_alpha_1",
          payload: {
            metaMessageId: "wamid.alpha_001",
            from: "919876543210",
            to: "10599887766",
            direction: "INBOUND",
            text: "Can we review the 200-seat enterprise quote before Friday's meeting?",
          },
        },
        mockDb
      );

      expect(result.isDuplicate).toBe(false);
      expect(result.duplicateStatus).toBe("UNIQUE");
      expect(result.activity.channel).toBe("WHATSAPP");
      expect(result.activity.activityType).toBe("WHATSAPP.RECEIVED");
      expect(result.activity.externalId).toBe("wamid.alpha_001");
      expect(result.activity.leadId).toBe("lead_alpha_1");
      expect(result.activity.contactId).toBe("contact_alpha_1");
      expect(result.activity.dealId).toBe("deal_alpha_1");
      expect(createdActivities).toHaveLength(1);
    });

    it("captures and normalizes outbound WhatsApp messages and media attachments", async () => {
      const result = await activityService.captureActivity(
        {
          organizationId: orgA,
          channel: "WHATSAPP",
          source: "META_WHATSAPP",
          externalId: "wamid.alpha_outbound_01",
          leadId: "lead_alpha_1",
          payload: {
            metaMessageId: "wamid.alpha_outbound_01",
            from: "10599887766",
            to: "919876543210",
            direction: "OUTBOUND",
            text: "[DOCUMENT] Enterprise_Quote_200_Seats.pdf",
            mediaUrl: "https://lookaside.fbsbx.com/whatsapp_business/attachments/quote.pdf",
          },
        },
        mockDb
      );

      expect(result.isDuplicate).toBe(false);
      expect(result.activity.channel).toBe("WHATSAPP");
      expect(result.activity.activityType).toBe("WHATSAPP.SENT");
      expect(result.activity.sourceMetadata.mediaUrl).toContain("quote.pdf");
      expect(createdActivities).toHaveLength(1);
    });

    it("prevents duplicate activity creation on repeated Meta webhook delivery with same metaId", async () => {
      const payload = {
        organizationId: orgA,
        channel: "WHATSAPP" as const,
        source: "META_WHATSAPP",
        externalId: "wamid.retry_test_777",
        payload: {
          metaMessageId: "wamid.retry_test_777",
          from: "919876543210",
          to: "10599887766",
          direction: "INBOUND" as const,
          text: "Confirming receipt of the proposal.",
        },
      };

      const firstAttempt = await activityService.captureActivity(payload, mockDb);
      expect(firstAttempt.isDuplicate).toBe(false);
      expect(createdActivities).toHaveLength(1);

      const secondAttempt = await activityService.captureActivity(payload, mockDb);
      expect(secondAttempt.isDuplicate).toBe(true);
      expect(secondAttempt.duplicateStatus).toBe("EXACT_DUPLICATE");
      expect(secondAttempt.activity.id).toBe(firstAttempt.activity.id);
      expect(createdActivities).toHaveLength(1);
    });
  });

  describe("2. Unified WhatsApp AI Context Service & Reliability", () => {
    it("retrieves and formats messages chronologically with media tags and phone normalization", async () => {
      const ctx = await waContextService.getWhatsAppContextForEntity(
        orgA,
        { phoneNumber: "+919876543210" },
        { tx: mockDb }
      );

      expect(ctx.hasConversations).toBe(true);
      expect(ctx.conversationCount).toBe(1);
      expect(ctx.totalMessagesRetrieved).toBe(3);
      expect(ctx.inboundCount).toBe(2);
      expect(ctx.outboundCount).toBe(1);
      expect(ctx.formattedTranscript).toContain(
        "INBOUND: Can we review the 200-seat enterprise quote before Friday's meeting?"
      );
      expect(ctx.formattedTranscript).toContain(
        "OUTBOUND: We have shared the enterprise tier pricing breakdown."
      );
      expect(ctx.formattedTranscript).toContain("INBOUND: [DOCUMENT] Signed_NDA_Apex.pdf");
    });

    it("gracefully handles missing or empty WhatsApp conversations", async () => {
      const ctx = await waContextService.getWhatsAppContextForEntity(
        orgA,
        { leadId: "non_existent_lead_999" },
        { tx: mockDb }
      );

      expect(ctx.hasConversations).toBe(false);
      expect(ctx.conversationCount).toBe(0);
      expect(ctx.totalMessagesRetrieved).toBe(0);
      expect(ctx.formattedTranscript).toBe("No recent WhatsApp messages");
      expect(ctx.signalHighlights).toEqual([]);
    });

    it("bounds and truncates oversized conversation histories to protect token limits", async () => {
      const longMessage = "A".repeat(800);
      conversationsStore[0].messages.push({
        id: "wa_msg_long",
        conversationId: "wa_conv_alpha_1",
        direction: "INBOUND",
        message: longMessage,
        mediaType: null,
        metaId: "wamid.alpha_long",
        createdAt: new Date("2026-10-10T09:10:00Z"),
      });

      const ctx = await waContextService.getWhatsAppContextForEntity(
        orgA,
        { leadId: "lead_alpha_1" },
        { tx: mockDb, maxCharsPerMessage: 100, maxTotalChars: 250 }
      );

      expect(ctx.truncated).toBe(true);
      expect(ctx.formattedTranscript.length).toBeLessThanOrEqual(250);
    });
  });

  describe("3. Meeting Preparation & Intelligence Integration", () => {
    it("injects WhatsApp activities and talking points into MeetingPreparationService without duplicating captured activities", async () => {
      await activityService.captureActivity(
        {
          organizationId: orgA,
          channel: "WHATSAPP",
          source: "META_WHATSAPP",
          externalId: "wamid.alpha_001",
          dealId: "deal_alpha_1",
          contactId: "contact_alpha_1",
          leadId: "lead_alpha_1",
          payload: {
            metaMessageId: "wamid.alpha_001",
            from: "919876543210",
            to: "10599887766",
            direction: "INBOUND",
            text: "Can we review the 200-seat enterprise quote before Friday's meeting?",
          },
        },
        mockDb
      );

      const prep = await meetingPrepService.prepareMeeting(
        {
          organizationId: orgA,
          meetingId: "meet_alpha_1",
        },
        mockDb
      );

      const whatsappActivities = prep.observedFacts.recentActivities.filter(
        (a) => a.channel === "WHATSAPP"
      );
      expect(whatsappActivities).toHaveLength(3);
      expect(
        prep.derivedContext.talkingPoints.some((tp) =>
          tp.includes("Address recent WhatsApp conversation (3 message(s)")
        )
      ).toBe(true);
    });

    it("includes WhatsApp signals in MeetingIntelligenceService prompt and deterministic fallback when AI provider fails", async () => {
      const meetingIntelService = new MeetingIntelligenceService();

      jest.spyOn(prisma.meeting, "findFirst").mockResolvedValue({
        id: "meet_alpha_1",
        organizationId: orgA,
        title: "Apex Commercial Finalization",
        startTime: new Date("2026-10-15T10:00:00Z"),
        dealId: "deal_alpha_1",
        contactId: "contact_alpha_1",
        leadId: "lead_alpha_1",
        deal: {
          name: "Apex Enterprise CRM Rollout",
          amount: 85000,
          stage: "HOT",
          health: { score: 88 },
          risks: [],
        },
        contact: contactsStore[0],
        lead: leadsStore[0],
        meetingAttendees: [{ email: "aarav@apexinfra.in" }],
      } as any);

      jest.spyOn(prisma.activity, "findMany").mockResolvedValue([] as any);
      jest
        .spyOn(prisma.whatsAppConversation, "findMany")
        .mockResolvedValue([conversationsStore[0]] as any);

      jest
        .spyOn(groq.chat.completions, "create")
        .mockRejectedValue(new Error("Groq API timeout"));

      let upsertedBrief: any = null;
      jest.spyOn(prisma.meetingIntelligence, "upsert").mockImplementation((async (args: any) => {
        upsertedBrief = args.create.prepBrief;
        return {
          id: "mi_alpha_1",
          meetingId: "meet_alpha_1",
          organizationId: orgA,
          status: "COMPLETED",
          prepBrief: upsertedBrief,
          tokensUsed: 0,
          modelName: "deterministic-fallback-v1",
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      }) as any);

      const dto = await meetingIntelService.generateMeetingPrep(orgA, "meet_alpha_1");

      expect(dto.modelName).toBe("deterministic-fallback-v1");
      expect(
        dto.prepBrief?.recentSignals.some((s) =>
          s.includes("WHATSAPP_INBOUND: [DOCUMENT] Signed_NDA_Apex.pdf")
        )
      ).toBe(true);
      expect(
        dto.prepBrief?.talkingPoints.some((tp) =>
          tp.includes("Address recent WhatsApp conversation topics (3 message(s) exchanged)")
        )
      ).toBe(true);
    });
  });

  describe("4. Customer 360 AI Context & Insights Integration", () => {
    it("embeds WhatsApp conversations, timeline events, and graph links into Customer 360 bounded context", async () => {
      const context = await customer360Service.buildCustomer360Context({
        customerId: "cust_alpha_1",
        organizationId: orgA,
        includeTimeline: true,
        includeGraph: true,
        tx: mockDb,
      });

      expect(context.boundedContext.profile.name).toBe("Apex Infra");
      expect(context.boundedContext.whatsappContext?.hasConversations).toBe(true);
      expect(context.boundedContext.whatsappContext?.totalMessages).toBe(3);
      expect(context.boundedContext.whatsappContext?.formattedTranscript).toContain(
        "Signed_NDA_Apex.pdf"
      );

      const waTimelineItems = context.boundedContext.recentTimeline.filter(
        (item) => item.type === "WHATSAPP"
      );
      expect(waTimelineItems).toHaveLength(3);

      const waGraphLinks = context.boundedContext.graphRelationships.filter(
        (rel) => rel.relation === "WHATSAPP_CONVERSATION"
      );
      expect(waGraphLinks).toHaveLength(1);
      expect(waGraphLinks[0].targetId).toBe("wa_conv_alpha_1");
    });

    it("passes WhatsApp context to AI model router during generateInsights and preserves failure handling", async () => {
      const context = await customer360Service.buildCustomer360Context({
        customerId: "cust_alpha_1",
        organizationId: orgA,
        includeTimeline: true,
        tx: mockDb,
      });

      const routeSpy = jest.spyOn(modelRouter, "routeCompletion").mockResolvedValue({
        success: true,
        data: {
          insights: [
            {
              insightId: "ins_wa_1",
              type: "NEXT_BEST_ACTION",
              text: "Review signed NDA received on WhatsApp and finalize 200-seat quote.",
              confidence: 0.94,
              evidenceIds: ["wa_msg_3", "wa_msg_1"],
            },
          ],
        },
        metrics: {
          model: "llama-3.3-70b-versatile",
          tier: "REASONING",
          latencyMs: 120,
          promptTokens: 300,
          completionTokens: 80,
          totalTokens: 380,
          fallbackUsed: false,
        },
      } as any);

      const insightsResponse = await customer360Service.generateInsights(context);
      expect(insightsResponse.insights).toHaveLength(1);
      expect(insightsResponse.insights[0].evidenceIds).toContain("wa_msg_3");

      const promptPassed = routeSpy.mock.calls[0][0].userPrompt;
      expect(promptPassed).toContain("Signed_NDA_Apex.pdf");
      expect(promptPassed).toContain("200-seat enterprise quote");

      routeSpy.mockResolvedValueOnce({
        success: false,
        data: null,
        rawText: "",
        error: "Provider rate limit exceeded",
        metrics: { latencyMs: 15 } as any,
      } as any);

      await expect(customer360Service.generateInsights(context)).rejects.toThrow(
        "Failed to generate insights: Provider rate limit exceeded"
      );
    });
  });

  describe("5. Multi-Tenant Isolation & Security", () => {
    it("rejects WhatsApp context retrieval when organizationId is missing", async () => {
      await expect(
        waContextService.getWhatsAppContextForEntity("", { leadId: "lead_alpha_1" }, { tx: mockDb })
      ).rejects.toThrow("Organization ID is required");
    });

    it("prevents cross-tenant leakage when Org A queries Org B leadId or phoneNumber", async () => {
      const crossLeadAttempt = await waContextService.getWhatsAppContextForEntity(
        orgA,
        { leadId: "lead_beta_1", phoneNumber: "919999988888" },
        { tx: mockDb }
      );

      expect(crossLeadAttempt.hasConversations).toBe(false);
      expect(crossLeadAttempt.conversationCount).toBe(0);
      expect(crossLeadAttempt.formattedTranscript).not.toContain("CONFIDENTIAL BETA TENANT MESSAGE");
    });

    it("blocks Org A from building Customer 360 context for an Org B customerId", async () => {
      await expect(
        customer360Service.buildCustomer360Context({
          customerId: "cust_beta_1",
          organizationId: orgA,
          tx: mockDb,
        })
      ).rejects.toThrow("Customer cust_beta_1 not found in organization");
    });
  });
});

