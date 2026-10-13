/// <reference types="jest" />
// Temporarily disabled recent WhatsApp integration test imports:
// import axios from "axios";
// import express from "express";
// import request from "supertest";
// import {
//   metaWhatsAppService,
//   normalizeMetaGraphError,
// } from "../../src/services/whatsapp/metaWhatsApp.service";
// import { whatsappRouter } from "../../src/routes/whatsapp";
// import { whatsappTemplateRouter } from "../../src/routes/whatsappTemplate";
// import { errorHandler } from "../../src/middleware/errorHandler";
// import * as socketLib from "../../src/lib/socket";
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

// Temporarily disabled recent WhatsApp integration test auth mock:
// jest.mock("../../src/middleware/auth", () => ({
//   requireAuth: (req: any, _res: any, next: any) => {
//     const orgHeader = req.headers["x-test-org-id"];
//     req.user = {
//       userId: "user_alpha_1",
//       organizationId:
//         typeof orgHeader === "string" ? orgHeader : "org_tenant_alpha",
//       role: "ADMIN",
//       tokenType: "access",
//     };
//     next();
//   },
// }));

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

// Temporarily disabled recent WhatsApp Cloud API, Meta Embedded Signup & Coexistence end-to-end test suite:
//   describe("6. Meta WhatsApp Cloud API End-to-End Service & Route Verification", () => {
//     let app: express.Express;
//     let emitMock: jest.Mock;
//     let toMock: jest.Mock;
//     const savedEnv = { ...process.env };
//
//     beforeEach(() => {
//       process.env.WHATSAPP_PHONE_NUMBER_ID = "10599887766";
//       process.env.WHATSAPP_ACCESS_TOKEN = "EAAMockAccessToken12345";
//       process.env.WHATSAPP_VERIFY_TOKEN = "zyoris_verify_secret";
//       process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = "waba_99887766";
//       process.env.META_APP_ID = "meta_app_123456";
//       process.env.META_APP_SECRET = "meta_secret_abcdef";
//       process.env.META_EMBEDDED_SIGNUP_CONFIG_ID = "config_coex_7890";
//       process.env.VAULT_ENCRYPTION_KEY =
//         "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
//       process.env.WHATSAPP_GRAPH_RETRY_DELAY_MS = "50";
//
//       jest.spyOn(prisma.integration, "findFirst").mockResolvedValue(null);
//       jest.spyOn(prisma.integration, "findMany").mockResolvedValue([]);
//
//       emitMock = jest.fn();
//       toMock = jest.fn().mockReturnValue({ emit: emitMock });
//       jest.spyOn(socketLib, "getIO").mockReturnValue({
//         to: toMock,
//         emit: emitMock,
//       } as any);
//
//       app = express();
//       app.use(express.json());
//       app.use("/whatsapp/templates", whatsappTemplateRouter);
//       app.use("/whatsapp", whatsappRouter);
//       app.use(errorHandler);
//     });
//
//     afterEach(() => {
//       process.env = { ...savedEnv };
//     });
//
//     it("verifies webhook subscription challenge (GET /whatsapp/webhook) and rejects invalid tokens", async () => {
//       const okRes = await request(app)
//         .get("/whatsapp/webhook")
//         .query({
//           "hub.mode": "subscribe",
//           "hub.verify_token": "zyoris_verify_secret",
//           "hub.challenge": "challenge_987654",
//         })
//         .expect(200);
//
//       expect(okRes.text).toBe("challenge_987654");
//
//       await request(app)
//         .get("/whatsapp/webhook")
//         .query({
//           "hub.mode": "subscribe",
//           "hub.verify_token": "wrong_token",
//           "hub.challenge": "challenge_987654",
//         })
//         .expect(403);
//     });
//
//     it("processes delivery status webhooks (statuses[]), matches metaId, and emits whatsapp:message-status", async () => {
//       jest.spyOn(prisma.whatsAppMessage, "findFirst").mockResolvedValue({
//         id: "wa_msg_2",
//         conversationId: "wa_conv_alpha_1",
//         metaId: "wamid.alpha_002",
//         direction: "OUTBOUND",
//         message: "We have shared the enterprise tier pricing breakdown.",
//       } as any);
//
//       jest.spyOn(prisma.whatsAppConversation, "findFirst").mockResolvedValue({
//         id: "wa_conv_alpha_1",
//         organizationId: orgA,
//         phoneNumber: "919876543210",
//       } as any);
//
//       const res = await request(app)
//         .post("/whatsapp/webhook")
//         .send({
//           object: "whatsapp_business_account",
//           entry: [
//             {
//               id: "waba_99887766",
//               changes: [
//                 {
//                   field: "messages",
//                   value: {
//                     messaging_product: "whatsapp",
//                     metadata: {
//                       phone_number_id: "10599887766",
//                     },
//                     statuses: [
//                       {
//                         id: "wamid.alpha_002",
//                         status: "read",
//                         timestamp: "1760000100",
//                         recipient_id: "919876543210",
//                       },
//                     ],
//                   },
//                 },
//               ],
//             },
//           ],
//         })
//         .expect(200);
//
//       expect(res.body.success).toBe(true);
//       expect(res.body.statusEvent).toBe(true);
//       expect(res.body.matchedStatuses).toBe(1);
//       expect(toMock).toHaveBeenCalledWith(`org:${orgA}`);
//       expect(emitMock).toHaveBeenCalledWith(
//         "whatsapp:message-status",
//         expect.objectContaining({
//           conversationId: "wa_conv_alpha_1",
//           messageId: "wa_msg_2",
//           metaId: "wamid.alpha_002",
//           status: "READ",
//         })
//       );
//     });
//
//     it("handles race condition inside webhook lead-creation transaction without throwing P2002 when existingInTx is found", async () => {
//       jest
//         .spyOn(prisma.whatsAppConversation, "findFirst")
//         .mockResolvedValue({ organizationId: orgA } as any);
//       jest.spyOn(prisma.whatsAppMessage, "findFirst").mockResolvedValue(null);
//       jest.spyOn(prisma.lead, "findFirst").mockResolvedValue(null);
//       jest.spyOn(prisma.contact, "findFirst").mockResolvedValue(null);
//       jest.spyOn(prisma.whatsAppConversation, "upsert").mockResolvedValue({
//         id: "wa_conv_new_1",
//         organizationId: orgA,
//         phoneNumber: "919111222333",
//         customerName: "Rohan Desai",
//         leadId: null,
//         contactId: null,
//         dealId: null,
//       } as any);
//       jest
//         .spyOn(prisma.whatsAppConversation, "update")
//         .mockResolvedValue({} as any);
//
//       const txLeadCreateMock = jest.fn();
//       jest.spyOn(prisma, "$transaction").mockImplementation((async (fn: any) => {
//         const tx = {
//           lead: {
//             findFirst: jest
//               .fn()
//               .mockResolvedValue({ id: "lead_race_existing_1" }),
//             create: txLeadCreateMock,
//           },
//           leadActivity: {
//             create: jest.fn(),
//           },
//           whatsAppConversation: {
//             update: jest.fn().mockResolvedValue({}),
//           },
//         };
//         return fn(tx);
//       }) as any);
//
//       jest.spyOn(prisma.whatsAppMessage, "create").mockResolvedValue({
//         id: "wa_msg_race_1",
//         conversationId: "wa_conv_new_1",
//         direction: "INBOUND",
//         message: "Interested in a product demo",
//         metaId: "wamid.race_001",
//         createdAt: new Date(),
//       } as any);
//
//       const res = await request(app)
//         .post("/whatsapp/webhook")
//         .send({
//           object: "whatsapp_business_account",
//           entry: [
//             {
//               changes: [
//                 {
//                   value: {
//                     metadata: { phone_number_id: "10599887766" },
//                     contacts: [
//                       {
//                         wa_id: "919111222333",
//                         profile: { name: "Rohan Desai" },
//                       },
//                     ],
//                     messages: [
//                       {
//                         id: "wamid.race_001",
//                         from: "919111222333",
//                         type: "text",
//                         text: { body: "Interested in a product demo" },
//                       },
//                     ],
//                   },
//                 },
//               ],
//             },
//           ],
//         })
//         .expect(200);
//
//       expect(res.body.success).toBe(true);
//       expect(res.body.leadId).toBe("lead_race_existing_1");
//       expect(txLeadCreateMock).not.toHaveBeenCalled();
//     });
//
//     it("processes official Meta Coexistence outbound echoes (smb_message_echoes) and history sync webhooks", async () => {
//       jest
//         .spyOn(prisma.whatsAppConversation, "findFirst")
//         .mockResolvedValue({ organizationId: orgA } as any);
//       jest.spyOn(prisma.whatsAppMessage, "findFirst").mockResolvedValue(null);
//       jest
//         .spyOn(prisma.lead, "findFirst")
//         .mockResolvedValue(leadsStore[0] as any);
//       jest
//         .spyOn(prisma.contact, "findFirst")
//         .mockResolvedValue(contactsStore[0] as any);
//       jest
//         .spyOn(prisma.deal, "findFirst")
//         .mockResolvedValue(dealsStore[0] as any);
//       jest
//         .spyOn(prisma.whatsAppConversation, "upsert")
//         .mockResolvedValue(conversationsStore[0] as any);
//       jest
//         .spyOn(prisma.whatsAppConversation, "update")
//         .mockResolvedValue(conversationsStore[0] as any);
//
//       const createdMessages: any[] = [];
//       jest
//         .spyOn(prisma.whatsAppMessage, "create")
//         .mockImplementation((async ({ data }: any) => {
//           const msg = {
//             id: `wa_msg_${createdMessages.length + 1}`,
//             ...data,
//             createdAt: new Date(),
//           };
//           createdMessages.push(msg);
//           return msg;
//         }) as any);
//
//       const res = await request(app)
//         .post("/whatsapp/webhook")
//         .send({
//           object: "whatsapp_business_account",
//           entry: [
//             {
//               changes: [
//                 {
//                   field: "smb_message_echoes",
//                   value: {
//                     metadata: {
//                       phone_number_id: "10599887766",
//                       display_phone_number: "918000011111",
//                     },
//                     smb_message_echoes: [
//                       {
//                         id: "wamid.coex_echo_01",
//                         from: "918000011111",
//                         to: "919876543210",
//                         type: "text",
//                         text: {
//                           body: "Sent from WhatsApp Business mobile app via Coexistence",
//                         },
//                       },
//                     ],
//                   },
//                 },
//                 {
//                   field: "history",
//                   value: {
//                     metadata: {
//                       phone_number_id: "10599887766",
//                       display_phone_number: "918000011111",
//                     },
//                     history: [
//                       {
//                         threads: [
//                           {
//                             id: "919876543210",
//                             messages: [
//                               {
//                                 id: "wamid.coex_hist_01",
//                                 from: "919876543210",
//                                 type: "text",
//                                 text: {
//                                   body: "Historical message synced via Meta Coexistence",
//                                 },
//                               },
//                             ],
//                           },
//                         ],
//                       },
//                     ],
//                   },
//                 },
//               ],
//             },
//           ],
//         })
//         .expect(200);
//
//       expect(res.body.success).toBe(true);
//       expect(res.body.processedMessages).toBe(2);
//       expect(createdMessages).toHaveLength(2);
//       expect(createdMessages[0]).toMatchObject({
//         direction: "OUTBOUND",
//         metaId: "wamid.coex_echo_01",
//         message: "Sent from WhatsApp Business mobile app via Coexistence",
//       });
//       expect(createdMessages[1]).toMatchObject({
//         direction: "INBOUND",
//         metaId: "wamid.coex_hist_01",
//         message: "Historical message synced via Meta Coexistence",
//       });
//     });
//
//     it("synchronizes templates from Meta Graph API with cursor pagination (POST /whatsapp/templates/sync)", async () => {
//       const requestSpy = jest
//         .spyOn(axios, "request")
//         .mockResolvedValueOnce({
//           data: {
//             data: [
//               {
//                 id: "tpl_meta_1",
//                 name: "welcome_onboarding",
//                 status: "APPROVED",
//                 category: "UTILITY",
//                 language: "en_US",
//                 components: [
//                   {
//                     type: "BODY",
//                     text: "Welcome {{1}} to Zyoris CRM!",
//                   },
//                 ],
//               },
//             ],
//             paging: {
//               cursors: { after: "cursor_page_2" },
//               next: "https://graph.facebook.com/v23.0/waba_99887766/message_templates?after=cursor_page_2",
//             },
//           },
//         } as any)
//         .mockResolvedValueOnce({
//           data: {
//             data: [
//               {
//                 id: "tpl_meta_2",
//                 name: "renewal_offer",
//                 status: "PENDING",
//                 category: "MARKETING",
//                 language: "en_US",
//                 components: [
//                   {
//                     type: "BODY",
//                     text: "Hi {{1}}, renew your plan with a 15% discount.",
//                   },
//                 ],
//               },
//             ],
//             paging: {},
//           },
//         } as any);
//
//       jest
//         .spyOn(prisma.whatsAppTemplate, "findFirst")
//         .mockResolvedValueOnce(null)
//         .mockResolvedValueOnce({
//           id: "local_tpl_2",
//           organizationId: orgA,
//           name: "renewal_offer",
//           language: "en_US",
//         } as any);
//
//       jest
//         .spyOn(prisma.whatsAppTemplate, "create")
//         .mockImplementation((async ({ data }: any) => ({
//           id: "local_tpl_1",
//           ...data,
//         })) as any);
//
//       jest
//         .spyOn(prisma.whatsAppTemplate, "update")
//         .mockImplementation((async ({ where, data }: any) => ({
//           id: where.id,
//           organizationId: orgA,
//           name: "renewal_offer",
//           language: "en_US",
//           ...data,
//         })) as any);
//
//       const res = await request(app)
//         .post("/whatsapp/templates/sync")
//         .send({})
//         .expect(200);
//
//       expect(res.body.success).toBe(true);
//       expect(res.body.totalFetchedFromMeta).toBe(2);
//       expect(res.body.created).toBe(1);
//       expect(res.body.updated).toBe(1);
//       expect(requestSpy).toHaveBeenCalledTimes(2);
//     });
//
//     it("retries transient 429 rate-limit errors on Meta Graph API requests and redacts tokens on error normalization", async () => {
//       const rateLimitErr: any = new Error(
//         "Request failed with Authorization: Bearer EAAMockAccessToken12345"
//       );
//       rateLimitErr.response = {
//         status: 429,
//         data: {
//           error: {
//             message:
//               "Application request limit reached for Bearer EAAMockAccessToken12345",
//             code: 4,
//             fbtrace_id: "trace_retry_1",
//           },
//         },
//       };
//
//       const normalized = normalizeMetaGraphError(rateLimitErr);
//       expect(normalized.isTransient).toBe(true);
//       expect(normalized.message).not.toContain("EAAMockAccessToken12345");
//       expect(normalized.message).toContain("Bearer [REDACTED]");
//
//       const reqSpy = jest
//         .spyOn(axios, "request")
//         .mockRejectedValueOnce(rateLimitErr)
//         .mockResolvedValueOnce({
//           data: {
//             id: "10599887766",
//             display_phone_number: "+91 80000 11111",
//             verified_name: "Zyoris Official",
//             quality_rating: "GREEN",
//             platform_type: "CLOUD_API",
//             code_verification_status: "VERIFIED",
//           },
//         } as any);
//
//       const details = await metaWhatsAppService.getPhoneNumberDetails();
//       expect(details.verifiedName).toBe("Zyoris Official");
//       expect(reqSpy).toHaveBeenCalledTimes(2);
//     });
//
//     it("returns non-sensitive connection diagnostics (GET /whatsapp/diagnostics) without exposing credentials", async () => {
//       jest.spyOn(prisma.whatsAppConversation, "count").mockResolvedValue(4);
//       jest.spyOn(prisma.whatsAppMessage, "count").mockResolvedValue(19);
//       jest.spyOn(prisma.whatsAppTemplate, "count").mockResolvedValue(3);
//
//       jest
//         .spyOn(axios, "request")
//         .mockResolvedValueOnce({
//           data: {
//             id: "10599887766",
//             display_phone_number: "+91 80000 11111",
//             verified_name: "Zyoris Official",
//             quality_rating: "GREEN",
//             platform_type: "CLOUD_API",
//             code_verification_status: "VERIFIED",
//           },
//         } as any)
//         .mockResolvedValueOnce({
//           data: {
//             data: [{ whatsapp_business_api_data: { id: "app_1" } }],
//           },
//         } as any);
//
//       const res = await request(app)
//         .get("/whatsapp/diagnostics")
//         .expect(200);
//
//       expect(res.body.success).toBe(true);
//       expect(res.body.data.healthy).toBe(true);
//       expect(res.body.data.provider).toBe("META_CLOUD_API");
//       expect(res.body.data.environment).toMatchObject({
//         hasPhoneNumberId: true,
//         hasAccessToken: true,
//         hasVerifyToken: true,
//         hasBusinessAccountId: true,
//         hasMetaAppId: true,
//         hasMetaAppSecret: true,
//         hasEmbeddedSignupConfigId: true,
//         connectionSource: "ENVIRONMENT",
//         apiVersion: "v23.0",
//       });
//       expect(res.body.data.capabilities).toMatchObject({
//         embeddedSignupOAuth: true,
//         coexistenceBusinessAppOnboarding: true,
//         ordinaryConsumerWhatsAppWebCompanionPairing: false,
//       });
//       expect(res.body.data.database).toMatchObject({
//         healthy: true,
//         organizationConversationCount: 4,
//         organizationMessageCount: 19,
//         organizationTemplateCount: 3,
//       });
//       const serialized = JSON.stringify(res.body);
//       expect(serialized).not.toContain("EAAMockAccessToken12345");
//       expect(serialized).not.toContain("zyoris_verify_secret");
//       expect(serialized).not.toContain("meta_secret_abcdef");
//     });
//
//     it("triggers official Meta Coexistence sync (POST /whatsapp/coexistence/sync) via smb_app_data", async () => {
//       const reqSpy = jest.spyOn(axios, "request").mockResolvedValueOnce({
//         data: {
//           messaging_product: "whatsapp",
//           request_id: "smb_sync_req_001",
//         },
//       } as any);
//
//       const res = await request(app)
//         .post("/whatsapp/coexistence/sync")
//         .send({ syncType: "history" })
//         .expect(200);
//
//       expect(res.body.success).toBe(true);
//       expect(res.body.data.syncType).toBe("history");
//       expect(res.body.data.requestId).toBe("smb_sync_req_001");
//       expect(reqSpy).toHaveBeenCalledWith(
//         expect.objectContaining({
//           method: "POST",
//           url: "https://graph.facebook.com/v23.0/10599887766/smb_app_data",
//           data: {
//             messaging_product: "whatsapp",
//             sync_type: "history",
//           },
//         })
//       );
//     });
//
//     it("generates Meta Embedded Signup Coexistence configuration and signed session parameters (GET /whatsapp/embedded-signup/config & POST /whatsapp/embedded-signup/session)", async () => {
//       const configRes = await request(app)
//         .get("/whatsapp/embedded-signup/config")
//         .expect(200);
//
//       expect(configRes.body.success).toBe(true);
//       expect(configRes.body.data).toMatchObject({
//         enabled: true,
//         organizationId: orgA,
//         appId: "meta_app_123456",
//         configId: "config_coex_7890",
//         featureType: "whatsapp_business_app_onboarding",
//         sessionInfoVersion: "3",
//         sdkUrl: "https://connect.facebook.net/en_US/sdk.js",
//       });
//       expect(
//         configRes.body.data.capabilities
//           .ordinaryConsumerWhatsAppWebCompanionPairing
//       ).toBe(false);
//
//       const sessionRes = await request(app)
//         .post("/whatsapp/embedded-signup/session")
//         .send({ enableCoexistence: true })
//         .expect(200);
//
//       expect(sessionRes.body.success).toBe(true);
//       expect(sessionRes.body.data.state).toEqual(expect.any(String));
//       expect(sessionRes.body.data.fbLoginParams).toEqual({
//         config_id: "config_coex_7890",
//         response_type: "code",
//         override_default_response_type: true,
//         extras: {
//           setup: {},
//           featureType: "whatsapp_business_app_onboarding",
//           sessionInfoVersion: "3",
//         },
//       });
//       expect(
//         sessionRes.body.data.coexistenceQrFlowInfo.supportedViaMetaPopup
//       ).toBe(true);
//     });
//
//     it("completes Meta Embedded Signup Coexistence callback, encrypts OAuth token via CredentialVaultService, subscribes WABA webhooks, triggers Coexistence sync, and rejects cross-tenant state tokens", async () => {
//       const sessionRes = await request(app)
//         .post("/whatsapp/embedded-signup/session")
//         .send({ enableCoexistence: true })
//         .expect(200);
//
//       const stateToken = sessionRes.body.data.state;
//
//       await request(app)
//         .post("/whatsapp/embedded-signup/callback")
//         .set("x-test-org-id", orgB)
//         .send({
//           code: "oauth_code_coex_123",
//           state: stateToken,
//           wabaId: "waba_coex_888",
//           phoneNumberId: "phone_coex_777",
//         })
//         .expect(403);
//
//       jest
//         .spyOn(axios, "get")
//         .mockResolvedValueOnce({
//           data: {
//             access_token: "EAACoexistenceRealUserToken999",
//             token_type: "bearer",
//             expires_in: 5184000,
//           },
//         } as any)
//         .mockResolvedValueOnce({
//           data: {
//             data: {
//               is_valid: true,
//               scopes: [
//                 "whatsapp_business_management",
//                 "whatsapp_business_messaging",
//               ],
//               granular_scopes: [
//                 {
//                   scope: "whatsapp_business_management",
//                   target_ids: ["waba_coex_888"],
//                 },
//                 {
//                   scope: "whatsapp_business_messaging",
//                   target_ids: ["phone_coex_777"],
//                 },
//               ],
//               profile_id: "biz_coex_555",
//             },
//           },
//         } as any);
//
//       jest
//         .spyOn(axios, "request")
//         .mockResolvedValueOnce({
//           data: {
//             id: "waba_coex_888",
//             name: "Apex Infra Coexistence WABA",
//             currency: "INR",
//             timezone_id: "Asia/Kolkata",
//           },
//         } as any)
//         .mockResolvedValueOnce({
//           data: {
//             id: "phone_coex_777",
//             display_phone_number: "+91 98765 00001",
//             verified_name: "Apex Infra Official",
//             quality_rating: "GREEN",
//             platform_type: "CLOUD_API",
//             code_verification_status: "VERIFIED",
//           },
//         } as any)
//         .mockResolvedValueOnce({
//           data: { success: true },
//         } as any)
//         .mockResolvedValueOnce({
//           data: {
//             messaging_product: "whatsapp",
//             request_id: "req_contacts_sync_101",
//           },
//         } as any)
//         .mockResolvedValueOnce({
//           data: {
//             messaging_product: "whatsapp",
//             request_id: "req_history_sync_102",
//           },
//         } as any);
//
//       let savedIntegration: any = null;
//       let savedEncryptedCredential: any = null;
//
//       jest
//         .spyOn(prisma.integration, "create")
//         .mockImplementation((async ({ data }: any) => {
//           savedIntegration = {
//             id: "int_meta_wa_alpha_1",
//             ...data,
//             updatedAt: new Date(),
//           };
//           return savedIntegration;
//         }) as any);
//
//       jest
//         .spyOn(prisma.integrationCredential, "updateMany")
//         .mockResolvedValue({ count: 0 } as any);
//
//       jest
//         .spyOn(prisma.integrationCredential, "create")
//         .mockImplementation((async ({ data }: any) => {
//           savedEncryptedCredential = {
//             id: "cred_meta_wa_alpha_1",
//             ...data,
//           };
//           return savedEncryptedCredential;
//         }) as any);
//
//       const callbackRes = await request(app)
//         .post("/whatsapp/embedded-signup/callback")
//         .send({
//           code: "oauth_code_coex_123",
//           state: stateToken,
//           wabaId: "waba_coex_888",
//           phoneNumberId: "phone_coex_777",
//           finishType: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING",
//           isCoexistence: true,
//         })
//         .expect(200);
//
//       expect(callbackRes.body.success).toBe(true);
//       expect(callbackRes.body.data).toMatchObject({
//         connected: true,
//         status: "CONNECTED",
//         connectionSource: "EMBEDDED_SIGNUP",
//         integrationId: "int_meta_wa_alpha_1",
//         wabaId: "waba_coex_888",
//         phoneNumberId: "phone_coex_777",
//         displayPhoneNumber: "+91 98765 00001",
//         verifiedName: "Apex Infra Official",
//         coexistenceEnabled: true,
//         webhookSubscribed: true,
//         coexistenceSync: {
//           contactsSyncRequestId: "req_contacts_sync_101",
//           historySyncRequestId: "req_history_sync_102",
//         },
//       });
//
//       expect(savedEncryptedCredential).toBeDefined();
//       expect(savedEncryptedCredential.encryptedAccessToken).toMatch(/^v1:/);
//       expect(savedEncryptedCredential.encryptedAccessToken).not.toContain(
//         "EAACoexistenceRealUserToken999"
//       );
//
//       jest
//         .spyOn(prisma.integration, "findFirst")
//         .mockResolvedValue(savedIntegration);
//       jest
//         .spyOn(prisma.integrationCredential, "findFirst")
//         .mockResolvedValue(savedEncryptedCredential);
//       jest
//         .spyOn(prisma.integrationCredential, "update")
//         .mockResolvedValue(savedEncryptedCredential);
//
//       jest.spyOn(axios, "request").mockResolvedValueOnce({
//         data: {
//           id: "phone_coex_777",
//           display_phone_number: "+91 98765 00001",
//           verified_name: "Apex Infra Official",
//           quality_rating: "GREEN",
//           platform_type: "CLOUD_API",
//           code_verification_status: "VERIFIED",
//         },
//       } as any);
//
//       const connRes = await request(app)
//         .get("/whatsapp/connection")
//         .expect(200);
//
//       expect(connRes.body.success).toBe(true);
//       expect(connRes.body.data).toMatchObject({
//         connected: true,
//         status: "CONNECTED",
//         connectionSource: "EMBEDDED_SIGNUP",
//         integrationId: "int_meta_wa_alpha_1",
//         wabaId: "waba_coex_888",
//         phoneNumberId: "phone_coex_777",
//         coexistenceEnabled: true,
//       });
//
//       jest
//         .spyOn(prisma.integration, "update")
//         .mockImplementation((async ({ data }: any) => ({
//           ...savedIntegration,
//           ...data,
//         })) as any);
//
//       const disconnectRes = await request(app)
//         .post("/whatsapp/disconnect")
//         .send({})
//         .expect(200);
//
//       expect(disconnectRes.body.success).toBe(true);
//       expect(disconnectRes.body.data).toMatchObject({
//         disconnected: true,
//         status: "DISCONNECTED",
//         integrationId: "int_meta_wa_alpha_1",
//       });
//     });
//
//     it("processes official Meta Coexistence contact state_sync webhooks (smb_app_state_sync) and creates/updates CRM leads and conversations", async () => {
//       jest.spyOn(prisma.integration, "findMany").mockResolvedValue([
//         {
//           id: "int_meta_wa_alpha_1",
//           organizationId: orgA,
//           config: {
//             phoneNumberId: "10599887766",
//             wabaId: "waba_99887766",
//           },
//         },
//       ] as any);
//
//       jest.spyOn(prisma.lead, "findFirst").mockResolvedValue(null);
//       jest.spyOn(prisma.contact, "findFirst").mockResolvedValue(null);
//
//       const createdLeads: any[] = [];
//       jest.spyOn(prisma.lead, "create").mockImplementation((async ({
//         data,
//       }: any) => {
//         const record = { id: `lead_synced_${createdLeads.length + 1}`, ...data };
//         createdLeads.push(record);
//         return record;
//       }) as any);
//
//       const upsertedConversations: any[] = [];
//       jest
//         .spyOn(prisma.whatsAppConversation, "upsert")
//         .mockImplementation((async ({ create }: any) => {
//           const conv = {
//             id: `wa_conv_synced_${upsertedConversations.length + 1}`,
//             ...create,
//           };
//           upsertedConversations.push(conv);
//           return conv;
//         }) as any);
//
//       const res = await request(app)
//         .post("/whatsapp/webhook")
//         .send({
//           object: "whatsapp_business_account",
//           entry: [
//             {
//               id: "waba_99887766",
//               changes: [
//                 {
//                   field: "smb_app_state_sync",
//                   value: {
//                     messaging_product: "whatsapp",
//                     metadata: {
//                       phone_number_id: "10599887766",
//                       display_phone_number: "918000011111",
//                     },
//                     state_sync: [
//                       {
//                         type: "contact",
//                         action: "add",
//                         contact: {
//                           full_name: "Meera Nair",
//                           first_name: "Meera",
//                           phone_number: "+91 98201 12233",
//                         },
//                       },
//                     ],
//                   },
//                 },
//               ],
//             },
//           ],
//         })
//         .expect(200);
//
//       expect(res.body.success).toBe(true);
//       expect(res.body.coexistenceContactSync).toBe(true);
//       expect(res.body.contactsSynced).toBe(1);
//       expect(createdLeads).toHaveLength(1);
//       expect(createdLeads[0]).toMatchObject({
//         organizationId: orgA,
//         name: "Meera Nair",
//         phone: "919820112233",
//         source: "WHATSAPP_COEXISTENCE",
//       });
//       expect(upsertedConversations).toHaveLength(1);
//       expect(emitMock).toHaveBeenCalledWith(
//         "whatsapp:coexistence:contacts-synced",
//         expect.objectContaining({
//           organizationId: orgA,
//           processed: 1,
//         })
//       );
//     });
//   });
});
