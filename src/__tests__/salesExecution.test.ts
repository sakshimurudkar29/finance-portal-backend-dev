import request from "supertest";
import app from "../app";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import { openApiSpec } from "../docs/swagger";
import { activityProcessingService } from "../services/salesExecution/activityProcessing.service";
import { meetingIntelligenceService } from "../services/salesExecution/meetingIntelligence.service";
import { sequenceEngineService } from "../services/salesExecution/sequenceEngine.service";
import { playbookEngineService } from "../services/salesExecution/playbookEngine.service";
import { quoteService } from "../services/salesExecution/quoteService.service";
import { esignWebhookService } from "../services/salesExecution/esignWebhook.service";
import * as PrismaClientPkg from "@prisma/client";

const SequenceStatus = (PrismaClientPkg as any).SequenceStatus || {
  DRAFT: "DRAFT",
  ACTIVE: "ACTIVE",
  PAUSED: "PAUSED",
  ARCHIVED: "ARCHIVED",
};

const SequenceEnrollmentStatus = (PrismaClientPkg as any).SequenceEnrollmentStatus || {
  ACTIVE: "ACTIVE",
  PAUSED: "PAUSED",
  COMPLETED: "COMPLETED",
  TERMINATED_REPLY: "TERMINATED_REPLY",
  TERMINATED_OPT_OUT: "TERMINATED_OPT_OUT",
  TERMINATED_CONVERTED: "TERMINATED_CONVERTED",
  CANCELLED: "CANCELLED",
  FAILED: "FAILED",
};

const SequenceExecutionStatus = (PrismaClientPkg as any).SequenceExecutionStatus || {
  PENDING: "PENDING",
  EXECUTING: "EXECUTING",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
  SKIPPED: "SKIPPED",
};

const QuoteStatus = (PrismaClientPkg as any).QuoteStatus || {
  DRAFT: "DRAFT",
  PENDING_APPROVAL: "PENDING_APPROVAL",
  APPROVED: "APPROVED",
  SENT: "SENT",
  ACCEPTED: "ACCEPTED",
  REJECTED: "REJECTED",
  EXPIRED: "EXPIRED",
};

const ESignEnvelopeStatus = (PrismaClientPkg as any).ESignEnvelopeStatus || {
  CREATED: "CREATED",
  SENT: "SENT",
  DELIVERED: "DELIVERED",
  SIGNED: "SIGNED",
  DECLINED: "DECLINED",
  VOIDED: "VOIDED",
};

const PlaybookRecommendationStatus = (PrismaClientPkg as any).PlaybookRecommendationStatus || {
  PENDING: "PENDING",
  APPLIED: "APPLIED",
  DISMISSED: "DISMISSED",
};

describe("BE-2 Sales Execution: Day 1, Day 2 & Day 3 Comprehensive Test Suite", () => {
  const orgA = "org_sales_alpha";
  const orgB = "org_sales_beta";

  const adminTokenA = signAccessToken({
    userId: "usr_admin_a",
    role: "ADMIN",
    organizationId: orgA,
  });

  const managerTokenA = signAccessToken({
    userId: "usr_manager_a",
    role: "MANAGER",
    organizationId: orgA,
  });

  const repTokenA = signAccessToken({
    userId: "usr_rep_a",
    role: "USER",
    organizationId: orgA,
  });

  const adminTokenB = signAccessToken({
    userId: "usr_admin_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  // Mock In-Memory Database Stores
  let mockUsers: any[] = [];
  let mockDeals: any[] = [];
  let mockContacts: any[] = [];
  let mockLeads: any[] = [];
  let mockMeetings: any[] = [];
  let mockMeetingIntelligence: any[] = [];
  let mockNormalizedActivities: any[] = [];
  let mockActivities: any[] = [];
  let mockDealActivities: any[] = [];
  let mockSequences: any[] = [];
  let mockSequenceSteps: any[] = [];
  let mockSequenceEnrollments: any[] = [];
  let mockSequenceStepExecutions: any[] = [];
  let mockPlaybooks: any[] = [];
  let mockPlaybookVersions: any[] = [];
  let mockPlaybookRecommendations: any[] = [];
  let mockQuotes: any[] = [];
  let mockQuoteItems: any[] = [];
  let mockESignEnvelopes: any[] = [];

  beforeEach(() => {
    // Reset stores
    mockUsers = [
      { id: "usr_admin_a", name: "Admin Alpha", email: "admin@alpha.com", organizationId: orgA, role: "ADMIN" },
      { id: "usr_manager_a", name: "Manager Alpha", email: "manager@alpha.com", organizationId: orgA, role: "MANAGER" },
      { id: "usr_rep_a", name: "Rep Alpha", email: "rep@alpha.com", organizationId: orgA, role: "USER" },
      { id: "usr_admin_b", name: "Admin Beta", email: "admin@beta.com", organizationId: orgB, role: "ADMIN" },
    ];

    mockDeals = [
      {
        id: "deal_1",
        organizationId: orgA,
        name: "Enterprise Cloud Modernization",
        stage: "HOT",
        opportunityType: "NEW_BUSINESS",
        region: "EMEA",
        amount: 150000,
        currency: "USD",
        health: { score: 55.0, status: "WARNING" },
        risks: [{ id: "r1", riskType: "LEGAL_PROCUREMENT_DELAY", severity: "HIGH", isActive: true }],
      },
      {
        id: "deal_b",
        organizationId: orgB,
        name: "Confidential Deal Beta",
        stage: "WARM",
        amount: 80000,
        currency: "USD",
      },
    ];

    mockContacts = [
      {
        id: "contact_1",
        organizationId: orgA,
        name: "Jane Doe",
        email: "jane.doe@acme.com",
        position: "Chief Technology Officer",
      },
    ];

    mockLeads = [
      {
        id: "lead_1",
        organizationId: orgA,
        name: "Robert Smith",
        company: "Smith Enterprises",
        status: "QUALIFIED",
      },
    ];

    mockMeetings = [
      {
        id: "meeting_1",
        organizationId: orgA,
        title: "Executive Architecture & Commercial Review",
        startTime: new Date("2026-09-30T10:00:00Z"),
        endTime: new Date("2026-09-30T11:00:00Z"),
        dealId: "deal_1",
        contactId: "contact_1",
        meetingAttendees: [{ email: "jane.doe@acme.com" }, { email: "rep@alpha.com" }],
      },
    ];

    mockMeetingIntelligence = [];
    mockNormalizedActivities = [];
    mockActivities = [];
    mockDealActivities = [];
    mockSequences = [
      {
        id: "seq_1",
        organizationId: orgA,
        name: "Enterprise Outbound Cadence",
        description: "4-touch multichannel sequence for enterprise leads",
        status: SequenceStatus.ACTIVE,
        createdById: "usr_manager_a",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    mockSequenceSteps = [
      {
        id: "step_1",
        organizationId: orgA,
        sequenceId: "seq_1",
        stepOrder: 1,
        stepType: "EMAIL",
        delayDays: 0,
        delayHours: 0,
        subject: "Transforming enterprise infrastructure",
        content: "Hi {{name}}, wanted to connect regarding your cloud goals...",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "step_2",
        organizationId: orgA,
        sequenceId: "seq_1",
        stepOrder: 2,
        stepType: "TASK",
        delayDays: 2,
        delayHours: 0,
        subject: "LinkedIn profile touch & connection request",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "step_3",
        organizationId: orgA,
        sequenceId: "seq_1",
        stepOrder: 3,
        stepType: "EMAIL",
        delayDays: 3,
        delayHours: 0,
        subject: "Case study: 40% reduction in cloud latency",
        content: "Sharing how peer enterprises accelerated delivery...",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    mockSequenceEnrollments = [
      {
        id: "enr_1",
        organizationId: orgA,
        sequenceId: "seq_1",
        dealId: "deal_1",
        contactId: "contact_1",
        currentStepIndex: 0,
        status: SequenceEnrollmentStatus.ACTIVE,
        nextRunAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    mockSequenceStepExecutions = [];
    mockPlaybooks = [];
    mockPlaybookVersions = [];
    mockPlaybookRecommendations = [];
    mockQuotes = [
      {
        id: "quote_std_1",
        organizationId: orgA,
        dealId: "deal_1",
        contactId: "contact_1",
        quoteNumber: "Q-STD-101",
        version: 1,
        status: QuoteStatus.DRAFT,
        currency: "USD",
        subtotal: 60000,
        discountPercentage: 10,
        discountAmount: 6000,
        taxAmount: 500,
        totalAmount: 54500,
        termsAndConditions: "Payment net 30 days upon contract execution.",
        requiresApproval: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "quote_pending_1",
        organizationId: orgA,
        dealId: "deal_1",
        contactId: "contact_1",
        quoteNumber: "Q-PND-202",
        version: 1,
        status: QuoteStatus.PENDING_APPROVAL,
        currency: "USD",
        subtotal: 100000,
        discountPercentage: 25,
        discountAmount: 25000,
        taxAmount: 0,
        totalAmount: 75000,
        requiresApproval: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    mockQuoteItems = [
      {
        id: "qi_1",
        quoteId: "quote_std_1",
        name: "Cloud Enterprise License (Annual)",
        quantity: 100,
        unitPrice: 500,
        totalPrice: 50000,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "qi_2",
        quoteId: "quote_std_1",
        name: "Professional Onboarding Services",
        quantity: 1,
        unitPrice: 10000,
        totalPrice: 10000,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "qi_3",
        quoteId: "quote_pending_1",
        name: "High Discount Custom Bundle",
        quantity: 1,
        unitPrice: 100000,
        totalPrice: 100000,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    mockESignEnvelopes = [
      {
        id: "env_std_1",
        organizationId: orgA,
        quoteId: "quote_std_1",
        externalEnvelopeId: "ext_env_std_1",
        provider: "INTERNAL_ESIGN",
        status: ESignEnvelopeStatus.SENT,
        signers: [
          { email: "jane.doe@acme.com", name: "Jane Doe", role: "SIGNER", status: "SENT", signedAt: null },
        ],
        webhookEvents: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    // Mock Prisma Methods
    jest.spyOn((prisma as any).user, "findUnique").mockImplementation(async (args: any) => {
      const id = args?.where?.id;
      const user = mockUsers.find((u) => u.id === id);
      if (user) {
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          isActive: true,
          isSuspended: false,
          organizationId: user.organizationId,
        };
      }
      return null;
    });

    jest.spyOn((prisma as any).deal, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      return (
        mockDeals.find(
          (d) => d.id === id && (!organizationId || d.organizationId === organizationId)
        ) || null
      );
    });

    jest.spyOn((prisma as any).contact, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      return (
        mockContacts.find(
          (c) => c.id === id && (!organizationId || c.organizationId === organizationId)
        ) || null
      );
    });

    jest.spyOn((prisma as any).lead, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      return (
        mockLeads.find(
          (l) => l.id === id && (!organizationId || l.organizationId === organizationId)
        ) || null
      );
    });

    jest.spyOn((prisma as any).meeting, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      const m = mockMeetings.find(
        (mt) => mt.id === id && (!organizationId || mt.organizationId === organizationId)
      );
      if (!m) return null;
      return {
        ...m,
        deal: mockDeals.find((d) => d.id === m.dealId) || null,
        contact: mockContacts.find((c) => c.id === m.contactId) || null,
        lead: mockLeads.find((l) => l.id === m.leadId) || null,
        meetingAttendees: m.meetingAttendees || [],
      };
    });

    jest.spyOn((prisma as any).meetingIntelligence, "findFirst").mockImplementation(
      async (args: any) => {
        const { meetingId, organizationId } = args?.where || {};
        return (
          mockMeetingIntelligence.find(
            (mi) =>
              mi.meetingId === meetingId &&
              (!organizationId || mi.organizationId === organizationId)
          ) || null
        );
      }
    );

    jest.spyOn((prisma as any).meetingIntelligence, "upsert").mockImplementation(
      async (args: any) => {
        const { where, update, create } = args;
        const index = mockMeetingIntelligence.findIndex((mi) => mi.meetingId === where.meetingId);
        if (index !== -1) {
          mockMeetingIntelligence[index] = {
            ...mockMeetingIntelligence[index],
            ...update,
            updatedAt: new Date(),
          };
          return mockMeetingIntelligence[index];
        } else {
          const rec = {
            id: `mi_${Date.now()}`,
            ...create,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          mockMeetingIntelligence.push(rec);
          return rec;
        }
      }
    );

    jest.spyOn((prisma as any).activity, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockActivities.filter((a) => {
        if (where.organizationId && a.organizationId !== where.organizationId) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).activity, "create").mockImplementation(async (args: any) => {
      const act = { id: `act_${Date.now()}_${Math.random()}`, ...args.data, createdAt: new Date() };
      mockActivities.push(act);
      return act;
    });

    jest.spyOn((prisma as any).dealActivity, "create").mockImplementation(async (args: any) => {
      const act = { id: `dact_${Date.now()}_${Math.random()}`, ...args.data, createdAt: new Date() };
      mockDealActivities.push(act);
      return act;
    });

    // Normalized Activity Event
    jest.spyOn((prisma as any).normalizedActivityEvent, "findUnique").mockImplementation(
      async (args: any) => {
        const { organizationId, idempotencyKey } =
          args?.where?.organizationId_idempotencyKey || {};
        return (
          mockNormalizedActivities.find(
            (na) =>
              na.organizationId === organizationId && na.idempotencyKey === idempotencyKey
          ) || null
        );
      }
    );

    jest.spyOn((prisma as any).normalizedActivityEvent, "findMany").mockImplementation(
      async (args: any) => {
        const where = args?.where || {};
        return mockNormalizedActivities.filter((na) => {
          if (where.organizationId && na.organizationId !== where.organizationId) return false;
          if (where.dealId && na.dealId !== where.dealId) return false;
          if (where.contactId && na.contactId !== where.contactId) return false;
          if (where.leadId && na.leadId !== where.leadId) return false;
          if (where.eventType && na.eventType !== where.eventType) return false;
          return true;
        });
      }
    );

    jest.spyOn((prisma as any).normalizedActivityEvent, "create").mockImplementation(
      async (args: any) => {
        const item = {
          id: `na_${Date.now()}_${Math.random()}`,
          ...args.data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockNormalizedActivities.push(item);
        return item;
      }
    );

    // Sequences
    jest.spyOn((prisma as any).salesSequence, "create").mockImplementation(async (args: any) => {
      const seq = {
        id: `seq_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockSequences.push(seq);
      return seq;
    });

    jest.spyOn((prisma as any).salesSequenceStep, "create").mockImplementation(async (args: any) => {
      const step = {
        id: `step_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockSequenceSteps.push(step);
      return step;
    });

    jest.spyOn((prisma as any).salesSequence, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId, status } = args?.where || {};
      const seq = mockSequences.find(
        (s) =>
          s.id === id &&
          (!organizationId || s.organizationId === organizationId) &&
          (!status || s.status === status)
      );
      if (!seq) return null;
      return {
        ...seq,
        steps: mockSequenceSteps
          .filter((st) => st.sequenceId === seq.id)
          .sort((a, b) => a.stepOrder - b.stepOrder),
        _count: {
          enrollments: mockSequenceEnrollments.filter((e) => e.sequenceId === seq.id).length,
        },
      };
    });

    jest.spyOn((prisma as any).salesSequence, "findMany").mockImplementation(async (args: any) => {
      const { organizationId } = args?.where || {};
      return mockSequences
        .filter((s) => !organizationId || s.organizationId === organizationId)
        .map((seq) => ({
          ...seq,
          steps: mockSequenceSteps
            .filter((st) => st.sequenceId === seq.id)
            .sort((a, b) => a.stepOrder - b.stepOrder),
          _count: {
            enrollments: mockSequenceEnrollments.filter((e) => e.sequenceId === seq.id).length,
          },
        }));
    });

    jest.spyOn((prisma as any).salesSequenceEnrollment, "findFirst").mockImplementation(
      async (args: any) => {
        const where = args?.where || {};
        const enrollment = mockSequenceEnrollments.find((e) => {
          if (where.id && e.id !== where.id) return false;
          if (where.organizationId && e.organizationId !== where.organizationId) return false;
          if (where.sequenceId && e.sequenceId !== where.sequenceId) return false;
          if (where.dealId && e.dealId !== where.dealId) return false;
          if (where.contactId && e.contactId !== where.contactId) return false;
          if (where.leadId && e.leadId !== where.leadId) return false;
          if (where.status?.in && !where.status.in.includes(e.status)) return false;
          return true;
        });
        if (!enrollment) return null;

        const seq = mockSequences.find((s) => s.id === enrollment.sequenceId);
        return {
          ...enrollment,
          sequence: seq
            ? {
                ...seq,
                steps: mockSequenceSteps
                  .filter((st) => st.sequenceId === seq.id)
                  .sort((a, b) => a.stepOrder - b.stepOrder),
              }
            : null,
        };
      }
    );

    jest.spyOn((prisma as any).salesSequenceEnrollment, "findMany").mockImplementation(
      async (args: any) => {
        const where = args?.where || {};
        return mockSequenceEnrollments.filter((e) => {
          if (where.organizationId && e.organizationId !== where.organizationId) return false;
          if (where.status?.in && !where.status.in.includes(e.status)) return false;
          if (where.OR) {
            const matches = where.OR.some(
              (cond: any) =>
                (cond.dealId && e.dealId === cond.dealId) ||
                (cond.contactId && e.contactId === cond.contactId) ||
                (cond.leadId && e.leadId === cond.leadId)
            );
            if (!matches) return false;
          }
          return true;
        });
      }
    );

    jest.spyOn((prisma as any).salesSequenceEnrollment, "create").mockImplementation(
      async (args: any) => {
        const enr = {
          id: `enr_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          ...args.data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockSequenceEnrollments.push(enr);
        return enr;
      }
    );

    jest.spyOn((prisma as any).salesSequenceEnrollment, "update").mockImplementation(
      async (args: any) => {
        const index = mockSequenceEnrollments.findIndex((e) => e.id === args.where.id);
        if (index === -1) throw new Error("Enrollment not found");
        mockSequenceEnrollments[index] = {
          ...mockSequenceEnrollments[index],
          ...args.data,
          updatedAt: new Date(),
        };
        return mockSequenceEnrollments[index];
      }
    );

    jest.spyOn((prisma as any).salesSequenceStepExecution, "findUnique").mockImplementation(
      async (args: any) => {
        const { executionKey } = args?.where || {};
        return mockSequenceStepExecutions.find((se) => se.executionKey === executionKey) || null;
      }
    );

    jest.spyOn((prisma as any).salesSequenceStepExecution, "upsert").mockImplementation(
      async (args: any) => {
        const { where, update, create } = args;
        const index = mockSequenceStepExecutions.findIndex((se) => se.executionKey === where.executionKey);
        if (index !== -1) {
          mockSequenceStepExecutions[index] = {
            ...mockSequenceStepExecutions[index],
            ...update,
            attempts: (mockSequenceStepExecutions[index].attempts || 0) + (update.attempts?.increment || 0),
            updatedAt: new Date(),
          };
          return mockSequenceStepExecutions[index];
        } else {
          const rec = {
            id: `exec_rec_${Date.now()}`,
            ...create,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          mockSequenceStepExecutions.push(rec);
          return rec;
        }
      }
    );

    jest.spyOn((prisma as any).salesSequenceStepExecution, "update").mockImplementation(
      async (args: any) => {
        const index = mockSequenceStepExecutions.findIndex((se) => se.id === args.where.id);
        if (index === -1) throw new Error("Step execution not found");
        mockSequenceStepExecutions[index] = {
          ...mockSequenceStepExecutions[index],
          ...args.data,
          updatedAt: new Date(),
        };
        return mockSequenceStepExecutions[index];
      }
    );

    // Playbooks
    jest.spyOn((prisma as any).salesPlaybook, "create").mockImplementation(async (args: any) => {
      const pb = {
        id: `pb_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockPlaybooks.push(pb);
      return pb;
    });

    jest.spyOn((prisma as any).salesPlaybookVersion, "create").mockImplementation(
      async (args: any) => {
        const v = {
          id: `pbv_${Date.now()}`,
          ...args.data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockPlaybookVersions.push(v);
        return v;
      }
    );

    jest.spyOn((prisma as any).salesPlaybook, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      const pb = mockPlaybooks.find(
        (p) => p.id === id && (!organizationId || p.organizationId === organizationId)
      );
      if (!pb) return null;
      return {
        ...pb,
        versions: mockPlaybookVersions.filter((v) => v.playbookId === pb.id),
      };
    });

    jest.spyOn((prisma as any).salesPlaybook, "findMany").mockImplementation(async (args: any) => {
      const { organizationId, isActive } = args?.where || {};
      return mockPlaybooks
        .filter(
          (p) =>
            (!organizationId || p.organizationId === organizationId) &&
            (isActive === undefined || p.isActive === isActive)
        )
        .map((pb) => ({
          ...pb,
          versions: mockPlaybookVersions.filter((v) => v.playbookId === pb.id),
        }));
    });

    jest.spyOn((prisma as any).salesPlaybookRecommendation, "upsert").mockImplementation(
      async (args: any) => {
        const { where, update, create } = args;
        const index = mockPlaybookRecommendations.findIndex((r) => r.id === where.id);
        if (index !== -1) {
          mockPlaybookRecommendations[index] = {
            ...mockPlaybookRecommendations[index],
            ...update,
            updatedAt: new Date(),
          };
          return mockPlaybookRecommendations[index];
        } else {
          const rec = {
            ...create,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          mockPlaybookRecommendations.push(rec);
          return rec;
        }
      }
    );

    jest.spyOn((prisma as any).salesPlaybookRecommendation, "findFirst").mockImplementation(
      async (args: any) => {
        const { id, organizationId } = args?.where || {};
        return (
          mockPlaybookRecommendations.find(
            (r) => r.id === id && (!organizationId || r.organizationId === organizationId)
          ) || null
        );
      }
    );

    jest.spyOn((prisma as any).salesPlaybookRecommendation, "update").mockImplementation(
      async (args: any) => {
        const index = mockPlaybookRecommendations.findIndex((r) => r.id === args.where.id);
        if (index === -1) throw new Error("Recommendation not found");
        mockPlaybookRecommendations[index] = {
          ...mockPlaybookRecommendations[index],
          ...args.data,
          updatedAt: new Date(),
        };
        return mockPlaybookRecommendations[index];
      }
    );

    // Quotes & E-Sign
    jest.spyOn((prisma as any).quote, "create").mockImplementation(async (args: any) => {
      const q = {
        id: `quote_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockQuotes.push(q);
      return q;
    });

    jest.spyOn((prisma as any).quoteItem, "create").mockImplementation(async (args: any) => {
      const item = {
        id: `qi_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockQuoteItems.push(item);
      return item;
    });

    jest.spyOn((prisma as any).quote, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      const q = mockQuotes.find(
        (quote) => quote.id === id && (!organizationId || quote.organizationId === organizationId)
      );
      if (!q) return null;
      return {
        ...q,
        items: mockQuoteItems.filter((i) => i.quoteId === q.id),
        eSignEnvelope: mockESSignEnvelopesFind(q.id),
        deal: mockDeals.find((d) => d.id === q.dealId) || null,
        contact: mockContacts.find((c) => c.id === q.contactId) || null,
      };
    });

    function mockESSignEnvelopesFind(quoteId: string) {
      return mockESignEnvelopes.find((e) => e.quoteId === quoteId) || null;
    }

    jest.spyOn((prisma as any).quote, "update").mockImplementation(async (args: any) => {
      const index = mockQuotes.findIndex((q) => q.id === args.where.id);
      if (index === -1) throw new Error("Quote not found");
      mockQuotes[index] = {
        ...mockQuotes[index],
        ...args.data,
        updatedAt: new Date(),
      };
      return mockQuotes[index];
    });

    jest.spyOn((prisma as any).quoteESignEnvelope, "upsert").mockImplementation(
      async (args: any) => {
        const { where, update, create } = args;
        const index = mockESignEnvelopes.findIndex((e) => e.quoteId === where.quoteId);
        if (index !== -1) {
          mockESignEnvelopes[index] = {
            ...mockESignEnvelopes[index],
            ...update,
            updatedAt: new Date(),
          };
          return mockESignEnvelopes[index];
        } else {
          const env = {
            id: `env_${Date.now()}`,
            ...create,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          mockESignEnvelopes.push(env);
          return env;
        }
      }
    );

    jest.spyOn((prisma as any).quoteESignEnvelope, "findFirst").mockImplementation(
      async (args: any) => {
        const where = args?.where || {};
        let envelope = null;
        if (where.OR) {
          envelope = mockESignEnvelopes.find(
            (e) =>
              where.OR.some(
                (cond: any) =>
                  (cond.externalEnvelopeId && e.externalEnvelopeId === cond.externalEnvelopeId) ||
                  (cond.id && e.id === cond.id)
              )
          );
        } else if (where.quoteId) {
          envelope = mockESignEnvelopes.find((e) => e.quoteId === where.quoteId);
        }
        if (!envelope) return null;
        return {
          ...envelope,
          quote: mockQuotes.find((q) => q.id === envelope.quoteId) || null,
        };
      }
    );

    jest.spyOn((prisma as any).quoteESignEnvelope, "update").mockImplementation(
      async (args: any) => {
        const index = mockESignEnvelopes.findIndex((e) => e.id === args.where.id);
        if (index === -1) throw new Error("Envelope not found");
        mockESignEnvelopes[index] = {
          ...mockESignEnvelopes[index],
          ...args.data,
          updatedAt: new Date(),
        };
        return mockESignEnvelopes[index];
      }
    );

    // Mock $transaction to execute sequentially
    jest.spyOn((prisma as any), "$transaction").mockImplementation(async (cb: any) => {
      if (typeof cb === "function") {
        return cb(prisma);
      }
      return cb;
    });
  });

  // ==========================================================================
  // DAY 1: ACTIVITY INGESTION + AI MEETING INTELLIGENCE + SHARED CONTRACTS
  // ==========================================================================
  describe("Day 1: Activity + AI + Shared Contracts", () => {
    it("should ingest normalized activity event idempotently (appears exactly once)", async () => {
      const payload = {
        idempotencyKey: "evt_meet_completed_001",
        eventType: "MEETING_COMPLETED",
        entityType: "DEAL",
        entityId: "deal_1",
        dealId: "deal_1",
        payload: {
          meetingTitle: "Enterprise Cloud Modernization Architecture Review",
          durationMinutes: 45,
          outcome: "ADVANCED_TO_PROPOSAL",
        },
      };

      // First call: Ingestion succeeds
      const res1 = await request(app)
        .post("/api/sales/activities/ingest")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send(payload);

      expect(res1.status).toBe(200);
      expect(res1.body.isDuplicate).toBe(false);
      expect(res1.body.status).toBe("PROCESSED");
      expect(res1.body.timelineEventId).toBeDefined();

      // Second call with same idempotencyKey: Returns existing duplicate without duplicating timeline entry
      const res2 = await request(app)
        .post("/api/sales/activities/ingest")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send(payload);

      expect(res2.status).toBe(200);
      expect(res2.body.isDuplicate).toBe(true);
      expect(res2.body.id).toBe(res1.body.id);
      expect(mockNormalizedActivities.length).toBe(1);
    });

    it("should retrieve normalized activity timeline with filter and pagination contracts", async () => {
      const res = await request(app)
        .get("/api/sales/activities/timeline?dealId=deal_1&limit=10")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.items).toBeDefined();
      expect(res.body.pagination).toBeDefined();
      expect(res.body.pagination.limit).toBe(10);
    });

    it("should generate structured AI meeting prep brief with CRM context gathering and fallback resilience", async () => {
      const res = await request(app)
        .post("/api/sales/meetings/meeting_1/prep")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send({ includeSignals: true });

      expect(res.status).toBe(200);
      expect(res.body.meetingId).toBe("meeting_1");
      expect(res.body.status).toBe("COMPLETED");
      expect(res.body.prepBrief).toBeDefined();
      expect(res.body.prepBrief.executiveBrief).toBeDefined();
      expect(Array.isArray(res.body.prepBrief.talkingPoints)).toBe(true);
      expect(Array.isArray(res.body.prepBrief.expectedObjections)).toBe(true);
      expect(res.body.modelName).toBeDefined();
    });

    it("should extract structured key points, action items, and decisions from meeting transcript", async () => {
      const transcript = `
        Jane Doe: We are ready to proceed with the Enterprise Cloud Modernization proposal.
        Sales Rep: Excellent. I will send the revised quote and terms by Thursday.
        Jane Doe: Agreed. Please include the 24/7 premium support add-on. We have decided to allocate the Q4 budget for this.
      `;

      const res = await request(app)
        .post("/api/sales/meetings/meeting_1/extract")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send({ transcript, notes: "Customer agreed to pricing tier" });

      expect(res.status).toBe(200);
      expect(res.body.summary).toBeDefined();
      expect(Array.isArray(res.body.keyPoints)).toBe(true);
      expect(Array.isArray(res.body.actionItems)).toBe(true);
      expect(Array.isArray(res.body.decisions)).toBe(true);
      expect(Array.isArray(res.body.suggestedActions)).toBe(true);
    });

    it("should reject unauthenticated actions with 401 Unauthorized", async () => {
      const res = await request(app).get("/api/sales/activities/timeline");
      expect(res.status).toBe(401);
    });
  });

  // ==========================================================================
  // DAY 2: SEQUENCES + WORKERS + ADAPTIVE PLAYBOOKS
  // ==========================================================================
  describe("Day 2: Sequence Workers + Playbooks", () => {
    let createdSequenceId: string;
    let enrollmentId: string;

    it("should create sales sequence with ordered steps and delays", async () => {
      const res = await request(app)
        .post("/api/sales/sequences")
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({
          name: "Enterprise Outbound Cadence",
          description: "4-touch multichannel sequence for enterprise leads",
          steps: [
            {
              stepOrder: 1,
              stepType: "EMAIL",
              delayDays: 0,
              delayHours: 0,
              subject: "Transforming enterprise infrastructure",
              content: "Hi {{name}}, wanted to connect regarding your cloud goals...",
            },
            {
              stepOrder: 2,
              stepType: "TASK",
              delayDays: 2,
              delayHours: 0,
              subject: "LinkedIn profile touch & connection request",
            },
            {
              stepOrder: 3,
              stepType: "EMAIL",
              delayDays: 3,
              delayHours: 0,
              subject: "Case study: 40% reduction in cloud latency",
              content: "Sharing how peer enterprises accelerated delivery...",
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.steps.length).toBe(3);
      createdSequenceId = res.body.id;
    });

    it("should enroll deal into sequence and initialize next step", async () => {
      const res = await request(app)
        .post("/api/sales/sequences/seq_1/enroll")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send({
          dealId: "deal_1",
          contactId: "contact_1",
        });

      expect(res.status).toBe(200);
      expect(res.body.id).toBeDefined();
      expect(res.body.currentStepIndex).toBe(0);
      expect(res.body.status).toBe(SequenceEnrollmentStatus.ACTIVE);
    });

    it("should execute sequence step with execution lock and prevent duplicate execution", async () => {
      // Step 1: Execute on seeded enrollment enr_1
      const res1 = await request(app)
        .post("/api/sales/sequences/enrollments/enr_1/execute-step")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(res1.status).toBe(200);
      expect(res1.body.status).toBe("STEP_EXECUTED");

      // Verify that enrollment has advanced to index 1 and entered WAITING status due to delayDays = 2
      const enrollment = mockSequenceEnrollments.find((e) => e.id === "enr_1");
      expect(enrollment.currentStepIndex).toBe(1);
      expect(enrollment.status).toBe(SequenceEnrollmentStatus.WAITING);

      // Verify that repeating execution while waiting reports delay / duplicate lock
      const res2 = await request(app)
        .post("/api/sales/sequences/enrollments/enr_1/execute-step")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(res2.status).toBe(200);
      expect(res2.body.status).toBe("WAITING_DELAY");
    });

    it("should pause sequence and strictly prevent paused sequence from executing", async () => {
      // Pause
      const pauseRes = await request(app)
        .post("/api/sales/sequences/enrollments/enr_1/pause")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(pauseRes.status).toBe(200);
      expect(pauseRes.body.status).toBe(SequenceEnrollmentStatus.PAUSED);

      // Attempt to execute step while paused: Must be blocked
      const execRes = await request(app)
        .post("/api/sales/sequences/enrollments/enr_1/execute-step")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(execRes.status).toBe(200);
      expect(execRes.body.status).toBe("ABORTED_PAUSED");

      // Resume
      const resumeRes = await request(app)
        .post("/api/sales/sequences/enrollments/enr_1/resume")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(resumeRes.status).toBe(200);
      expect(resumeRes.body.status).toBe(SequenceEnrollmentStatus.ACTIVE);
    });

    it("should automatically transition sequence enrollment to REPLIED upon incoming reply activity", async () => {
      await activityProcessingService.ingestActivity(orgA, {
        idempotencyKey: `reply_trigger_${Date.now()}`,
        eventType: "EMAIL_REPLIED",
        entityType: "DEAL",
        entityId: "deal_1",
        dealId: "deal_1",
        contactId: "contact_1",
        payload: {
          subject: "Re: Transforming enterprise infrastructure",
          replyText: "Thanks for reaching out, let's talk next Monday.",
        },
      });

      const updated = mockSequenceEnrollments.find((e) => e.id === "enr_1");
      expect(updated.status).toBe(SequenceEnrollmentStatus.REPLIED);
    });

    it("should create adaptive sales playbook and evaluate recommendations matching deal context", async () => {
      // 1. Create Playbook
      const pbRes = await request(app)
        .post("/api/sales/playbooks")
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({
          name: "High-Value Enterprise Modernization Playbook",
          description: "Recommended sales strategy for deals > $100k in EMEA",
          dealType: "NEW_BUSINESS",
          rules: {
            minAmount: 100000,
            region: "EMEA",
          },
          steps: [
            {
              order: 1,
              title: "Executive Sponsor Alignment",
              description: "Schedule peer-level executive meeting with VP of Technology",
              actionType: "SCHEDULE_EXECUTIVE_TOUCHPOINT",
              mandatory: true,
            },
            {
              order: 2,
              title: "Security & Legal Acceleration",
              description: "Pre-emptively submit SOC2 and GDPR compliance packet",
              actionType: "SUBMIT_SECURITY_PACKET",
              mandatory: false,
            },
          ],
        });

      expect(pbRes.status).toBe(201);
      expect(pbRes.body.id).toBeDefined();

      // 2. Evaluate Playbook for deal_1 (amount = $150k, region = EMEA, opportunityType = NEW_BUSINESS)
      const recRes = await request(app)
        .get("/api/sales/playbooks/recommendations/deal_1")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(recRes.status).toBe(200);
      expect(Array.isArray(recRes.body)).toBe(true);
      expect(recRes.body.length).toBeGreaterThan(0);
      expect(recRes.body[0].playbookName).toBe("High-Value Enterprise Modernization Playbook");
      expect(recRes.body[0].contextMatchScore).toBeGreaterThanOrEqual(1.0);

      // 3. Action Recommendation: Accept
      const recId = recRes.body[0].id;
      const actRes = await request(app)
        .post(`/api/sales/playbooks/recommendations/${recId}/action`)
        .set("Authorization", `Bearer ${repTokenA}`)
        .send({ action: "ACCEPT" });

      expect(actRes.status).toBe(200);
      expect(actRes.body.status).toBe(PlaybookRecommendationStatus.ACCEPTED);
    });
  });

  // ==========================================================================
  // DAY 3: QUOTES + E-SIGN WEBHOOKS + INTEGRATION HARDENING
  // ==========================================================================
  describe("Day 3: Quotes + E-Sign + Integration Hardening", () => {
    let pendingQuoteId: string;
    let standardQuoteId: string;

    it("should create standard quote and calculate pricing accurately", async () => {
      const res = await request(app)
        .post("/api/sales/quotes")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send({
          dealId: "deal_1",
          contactId: "contact_1",
          currency: "USD",
          discountPercentage: 10, // <= 15% discount, starts in DRAFT
          taxAmount: 500,
          termsAndConditions: "Payment net 30 days upon contract execution.",
          items: [
            {
              name: "Cloud Enterprise License (Annual)",
              quantity: 100,
              unitPrice: 500, // $50,000
            },
            {
              name: "Professional Onboarding Services",
              quantity: 1,
              unitPrice: 10000, // $10,000
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.subtotal).toBe(60000);
      expect(res.body.discountAmount).toBe(6000);
      expect(res.body.totalAmount).toBe(54500); // 60000 - 6000 + 500
      expect(res.body.status).toBe(QuoteStatus.DRAFT);
      expect(res.body.requiresApproval).toBe(false);
      standardQuoteId = res.body.id;
    });

    it("should enforce manager approval requirement on high-discount quotes (> 15%)", async () => {
      const res = await request(app)
        .post("/api/sales/quotes")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send({
          dealId: "deal_1",
          discountPercentage: 25, // > 15% discount triggers PENDING_APPROVAL
          items: [{ name: "High Discount Custom Bundle", quantity: 1, unitPrice: 100000 }],
        });

      expect(res.status).toBe(201);
      expect(res.body.requiresApproval).toBe(true);
      expect(res.body.status).toBe(QuoteStatus.PENDING_APPROVAL);
      pendingQuoteId = res.body.id;
    });

    it("should reject approval by standard user (403 Forbidden) and allow approval by Manager/Admin", async () => {
      // Rep attempts to approve: Forbidden
      const repRes = await request(app)
        .post("/api/sales/quotes/quote_pending_1/approve")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(repRes.status).toBe(403);

      // Manager approves: Succeeded
      const mgrRes = await request(app)
        .post("/api/sales/quotes/quote_pending_1/approve")
        .set("Authorization", `Bearer ${managerTokenA}`);

      expect(mgrRes.status).toBe(200);
      expect(mgrRes.body.status).toBe(QuoteStatus.APPROVED);
      expect(mgrRes.body.approvedById).toBe("usr_manager_a");
    });

    it("should generate versioned PDF proposal document and persist storage URL", async () => {
      const res = await request(app)
        .post("/api/sales/quotes/quote_std_1/generate-pdf")
        .set("Authorization", `Bearer ${repTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.documentUrl).toBeDefined();
      expect(res.body.storageKey).toBeDefined();

      const quote = mockQuotes.find((q) => q.id === "quote_std_1");
      expect(quote.documentUrl).toBe(res.body.documentUrl);
    });

    it("should initiate e-sign envelope and transition quote to SENT", async () => {
      const res = await request(app)
        .post("/api/sales/quotes/quote_std_1/send-esign")
        .set("Authorization", `Bearer ${repTokenA}`)
        .send({
          signers: [
            { email: "jane.doe@acme.com", name: "Jane Doe", role: "SIGNER" },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(ESignEnvelopeStatus.SENT);
      expect(res.body.externalEnvelopeId).toBeDefined();

      const quote = mockQuotes.find((q) => q.id === "quote_std_1");
      expect(quote.status).toBe(QuoteStatus.SENT);
    });

    it("should process E-sign webhook idempotently and synchronize SIGNED status", async () => {
      const webhookPayload = {
        eventId: "wh_event_signed_999",
        envelopeId: "ext_env_std_1",
        eventType: "ENVELOPE_SIGNED" as const,
        signerEmail: "jane.doe@acme.com",
        signedDocumentUrl: "https://storage.zyoris.com/signed/quote_signed.pdf",
        signatureIp: "192.168.1.100",
        timestamp: new Date().toISOString(),
      };

      // First webhook call: Succeeded
      const res1 = await request(app)
        .post("/api/sales/esign/webhook")
        .send(webhookPayload);

      expect(res1.status).toBe(200);
      expect(res1.body.status).toBe(ESignEnvelopeStatus.SIGNED);
      expect(res1.body.isDuplicate).toBe(false);

      const quote = mockQuotes.find((q) => q.id === "quote_std_1");
      expect(quote.status).toBe(QuoteStatus.SIGNED);

      // Second webhook call with same eventId: Idempotent no-op
      const res2 = await request(app)
        .post("/api/sales/esign/webhook")
        .send(webhookPayload);

      expect(res2.status).toBe(200);
      expect(res2.body.isDuplicate).toBe(true);
    });

    it("should isolate Organization B from accessing Organization A's quotes or sequences", async () => {
      // Organization B attempts to access Organization A's quote
      const quoteRes = await request(app)
        .get("/api/sales/quotes/quote_std_1")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(quoteRes.status).toBe(404);

      // Organization B attempts to view Organization A's meeting intelligence
      const meetingRes = await request(app)
        .get("/api/sales/meetings/meeting_1/intelligence")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(meetingRes.status).toBe(404);
    });

    it("should verify OpenAPI / Swagger documentation contains Sales Execution routes", () => {
      const paths = openApiSpec.paths;
      expect(paths["/api/sales/activities/ingest"]).toBeDefined();
      expect(paths["/api/sales/activities/timeline"]).toBeDefined();
      expect(paths["/api/sales/meetings/{id}/prep"]).toBeDefined();
      expect(paths["/api/sales/meetings/{id}/extract"]).toBeDefined();
      expect(paths["/api/sales/sequences"]).toBeDefined();
      expect(paths["/api/sales/playbooks"]).toBeDefined();
      expect(paths["/api/sales/quotes"]).toBeDefined();
      expect(paths["/api/sales/esign/webhook"]).toBeDefined();
    });
  });
});

