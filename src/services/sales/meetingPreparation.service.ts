import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import {
  MeetingPrepRequest,
  MeetingPrepResponse,
} from "../../contracts/meetingIntelligence.contract";
import { whatsAppAiContextService } from "../ai/whatsAppAiContext.service";

export interface GenerateMeetingPrepOptions extends MeetingPrepRequest {
  organizationId: string;
}

export class MeetingPreparationService {
  /**
   * Generates a grounded meeting preparation brief aggregating CRM facts.
   * Clearly separates verified facts from derived engagement health and recommendations.
   */
  async prepareMeeting(
    options: GenerateMeetingPrepOptions,
    tx: any = defaultPrisma
  ): Promise<MeetingPrepResponse> {
    const { organizationId, meetingId, dealId: rawDealId, customerId: rawCustomerId, contactId: rawContactId } = options;

    if (!organizationId) {
      throw AppError.badRequest("Organization ID is required for meeting preparation.");
    }

    let dealId = rawDealId;
    let customerId = rawCustomerId;
    let contactId = rawContactId;
    let leadId = options.leadId;
    let leadRecord: any = null;
    let dealRecord: any = null;
    let meetingTitle = options.meetingTitle || "Sales Strategy Discussion";
    let scheduledStartTime = options.scheduledStartTime ? new Date(options.scheduledStartTime) : undefined;
    let meetingAttendees: string[] = options.attendeeEmails || [];

    // 1. Hydrate from Meeting if meetingId provided
    if (meetingId) {
      const meeting = await tx.meeting.findFirst({
        where: { id: meetingId, organizationId },
        include: {
          meetingAttendees: true,
          lead: true,
        },
      });

      if (meeting) {
        meetingTitle = meeting.title;
        scheduledStartTime = meeting.startTime;
        if (!dealId && meeting.dealId) dealId = meeting.dealId;
        if (!contactId && meeting.contactId) contactId = meeting.contactId;
        if (!leadId && meeting.leadId) leadId = meeting.leadId;
        if (meeting.lead) leadRecord = meeting.lead;
        if (meeting.meetingAttendees && meeting.meetingAttendees.length > 0) {
          const attendeeEmails = meeting.meetingAttendees.map((a: any) => a.email);
          meetingAttendees = Array.from(new Set([...meetingAttendees, ...attendeeEmails]));
        }
      } else {
        // Fallback: The passed ID might be a leadId or dealId from the sales UI
        const maybeLead = await tx.lead.findFirst({
          where: { id: meetingId, organizationId },
        });
        if (maybeLead) {
          leadId = maybeLead.id;
          leadRecord = maybeLead;
          meetingTitle = `Sales Strategy: ${maybeLead.name || maybeLead.company || "Prospective Client"}`;
        } else if (tx.deal?.findFirst) {
          const maybeDeal = await tx.deal.findFirst({
            where: { id: meetingId, organizationId },
          });
          if (maybeDeal) {
            dealId = maybeDeal.id;
            dealRecord = maybeDeal;
            meetingTitle = `Deal Review: ${maybeDeal.name}`;
          }
        }

        if (!leadRecord && !dealRecord && !dealId && !customerId && !contactId) {
          throw AppError.notFound(`Meeting '${meetingId}' not found.`);
        }
      }
    }

    if (leadId && !leadRecord && tx.lead?.findFirst) {
      leadRecord = await tx.lead.findFirst({
        where: { id: leadId, organizationId },
      });
    }

    // 2. Hydrate from Deal if dealId provided
    if (dealId && !dealRecord && tx.deal?.findFirst) {
      dealRecord = await tx.deal.findFirst({
        where: { id: dealId, organizationId },
        include: {
          company: true,
          contact: true,
          customer: true,
        },
      });

      if (dealRecord) {
        if (!customerId && dealRecord.customerId) customerId = dealRecord.customerId;
        if (!contactId && dealRecord.contactId) contactId = dealRecord.contactId;
      }
    }

    // 3. Hydrate Customer & Company
    let customerRecord: any = null;
    let companyRecord: any = dealRecord?.company || null;
    if (customerId && tx.customer?.findFirst) {
      customerRecord = await tx.customer.findFirst({
        where: { id: customerId, organizationId },
        include: { company: true, contact: true },
      });
      if (customerRecord?.company && !companyRecord) {
        companyRecord = customerRecord.company;
      }
      if (customerRecord?.contact && !contactId) {
        contactId = customerRecord.contact.id;
      }
    }

    // 4. Hydrate Contact
    let contactRecord: any = dealRecord?.contact || customerRecord?.contact || null;
    if (contactId && !contactRecord && tx.contact?.findFirst) {
      contactRecord = await tx.contact.findFirst({
        where: { id: contactId, organizationId },
        include: { company: true },
      });
      if (contactRecord?.company && !companyRecord) {
        companyRecord = contactRecord.company;
      }
    }
    if (!companyRecord && leadRecord?.company) {
      companyRecord = {
        id: `lead-org-${leadRecord.id}`,
        name: leadRecord.company,
        industry: null,
        website: null,
      };
    }

    // 5. Gather Recent Activities (captured activities, emails, calls, meetings, and WhatsApp)
    const activityOr = [
      ...(customerId ? [{ customerId }] : []),
      ...(dealId ? [{ dealId }] : []),
      ...(contactId ? [{ contactId }] : []),
      ...(leadId ? [{ leadId }] : []),
    ];

    let recentActivitiesRaw: any[] = [];
    if (activityOr.length > 0 && tx.capturedActivity?.findMany) {
      try {
        recentActivitiesRaw = await tx.capturedActivity.findMany({
          where: {
            organizationId,
            OR: activityOr,
          },
          orderBy: { occurredAt: "desc" },
          take: 10,
        });
      } catch (err) {
        logger.warn({ err, organizationId }, "Failed to query capturedActivity during meeting prep");
      }
    }

    const capturedExternalIds = new Set(
      recentActivitiesRaw
        .map((a: any) => a.externalId || a.sourceMetadata?.metaMessageId)
        .filter(Boolean)
    );

    const recentActivities = recentActivitiesRaw.map((a: any) => ({
      id: a.id,
      channel: a.channel,
      activityType: a.activityType,
      subject: a.subject,
      occurredAt: a.occurredAt,
    }));

    const whatsAppContext = await whatsAppAiContextService.getWhatsAppContextForEntity(
      organizationId,
      {
        customerId,
        dealId,
        contactId,
        leadId,
        phoneNumber: contactRecord?.phone || customerRecord?.phone || leadRecord?.phone,
      },
      { tx, maxTotalMessages: 20, maxTotalChars: 4000 }
    );

    if (whatsAppContext.hasConversations) {
      for (const conv of whatsAppContext.conversations) {
        for (const msg of conv.recentMessages) {
          if (msg.metaId && capturedExternalIds.has(msg.metaId)) {
            continue;
          }
          if (recentActivities.some((a: any) => a.id === msg.id)) {
            continue;
          }
          recentActivities.push({
            id: msg.id,
            channel: "WHATSAPP",
            activityType: msg.direction === "INBOUND" ? "WHATSAPP.RECEIVED" : "WHATSAPP.SENT",
            subject: `WhatsApp ${msg.direction.toLowerCase()}: ${msg.text.slice(0, 80)}`,
            occurredAt: new Date(msg.createdAt),
          });
        }
      }
      recentActivities.sort(
        (a: any, b: any) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
      );
      if (recentActivities.length > 10) {
        recentActivities.length = 10;
      }
    }

    // 6. Gather Prior Commitments & Action Items from past Meeting Intelligence
    const intelOr = [
      ...(meetingId ? [{ meetingId }] : []),
      ...(customerId ? [{ customerId }] : []),
      ...(dealId ? [{ dealId }] : []),
      ...(contactId ? [{ contactId }] : []),
    ];

    let priorIntelligences: any[] = [];
    if (intelOr.length > 0 && tx.meetingIntelligence?.findMany) {
      try {
        priorIntelligences = await tx.meetingIntelligence.findMany({
          where: {
            organizationId,
            status: "COMPLETED",
            OR: intelOr,
          },
          orderBy: { createdAt: "desc" },
          take: 5,
        });
      } catch (err) {
        logger.warn({ err, organizationId }, "Failed to query meetingIntelligence during meeting prep");
      }
    }

    const previousCommitments: Array<{ description: string; status: string; date?: string }> = [];
    const openActionItems: Array<{ task: string; assignee?: string; dueDate?: string }> = [];
    const knownRisks: Array<{ risk: string; severity: string }> = [];

    for (const intel of priorIntelligences) {
      if (Array.isArray(intel.commitments)) {
        for (const c of intel.commitments) {
          if (c && typeof c === "object" && c.description) {
            previousCommitments.push({
              description: c.description,
              status: c.status || "PENDING",
              date: intel.createdAt.toISOString().slice(0, 10),
            });
          }
        }
      }
      if (Array.isArray(intel.actionItems)) {
        for (const a of intel.actionItems) {
          if (a && typeof a === "object" && a.task) {
            openActionItems.push({
              task: a.task,
              assignee: a.assignee || undefined,
              dueDate: a.dueDate || undefined,
            });
          }
        }
      }
      if (Array.isArray(intel.risks)) {
        for (const r of intel.risks) {
          if (r && typeof r === "object" && r.description) {
            knownRisks.push({
              risk: r.description,
              severity: r.severity || "MEDIUM",
            });
          }
        }
      }
    }

    // 7. Derive Deal Health & Engagement Velocity
    let dealHealth = "STABLE";
    let engagementVelocity = "MODERATE";

    if (dealRecord) {
      const isDeadOrLost = dealRecord.stage === "DEAD" || dealRecord.stage === "LOST";
      const isCloseDatePast = dealRecord.closeDate && new Date(dealRecord.closeDate) < new Date();
      if (isDeadOrLost || isCloseDatePast) {
        dealHealth = "AT_RISK";
      } else if (dealRecord.stage === "HOT" || dealRecord.stage === "WON") {
        dealHealth = "STRONG";
      }
    }

    if (recentActivities.length >= 5) {
      engagementVelocity = "HIGH";
    } else if (recentActivities.length === 0) {
      engagementVelocity = "LOW";
    }

    // 8. Grounded Stakeholders
    const stakeholders: Array<{ name: string; role?: string; email?: string; phone?: string }> = [];
    if (contactRecord) {
      stakeholders.push({
        name: contactRecord.name,
        role: contactRecord.position || "Primary Contact",
        email: contactRecord.email || undefined,
        phone: contactRecord.phone || undefined,
      });
    }
    if (leadRecord && stakeholders.length === 0) {
      stakeholders.push({
        name: leadRecord.name,
        role: leadRecord.title || "Prospective Lead",
        email: leadRecord.email || undefined,
        phone: leadRecord.phone || undefined,
      });
    }
    for (const email of meetingAttendees) {
      if (!stakeholders.some((s) => s.email === email)) {
        stakeholders.push({
          name: email.split("@")[0],
          role: "Attendee",
          email,
        });
      }
    }

    // 9. Structured Talking Points & Agenda grounded in data
    const talkingPoints: string[] = [];
    if (dealRecord) {
      talkingPoints.push(`Review active deal "${dealRecord.name}" (Stage: ${dealRecord.stage}, Amount: ${dealRecord.currency} ${dealRecord.amount}).`);
    }
    if (openActionItems.length > 0) {
      talkingPoints.push(`Follow up on ${openActionItems.length} outstanding action items from previous discussions.`);
    }
    if (previousCommitments.length > 0) {
      talkingPoints.push(`Review status of previous commitments (${previousCommitments[0].description}).`);
    }
    if (whatsAppContext.hasConversations) {
      const latestHighlight = whatsAppContext.signalHighlights[0] || "recent messages";
      talkingPoints.push(
        `Address recent WhatsApp conversation (${whatsAppContext.totalMessagesRetrieved} message(s); latest: ${latestHighlight}).`
      );
    }
    if (companyRecord) {
      talkingPoints.push(`Align on organization goals for ${companyRecord.name}.`);
    }

    const suggestedAgenda: Array<{ topic: string; durationMins: number; rationale: string }> = [
      {
        topic: "Welcome & Context Alignment",
        durationMins: 5,
        rationale: "Align on meeting purpose and current engagement status.",
      },
    ];

    if (dealRecord) {
      suggestedAgenda.push({
        topic: `Deal Review: ${dealRecord.name}`,
        durationMins: 15,
        rationale: `Evaluate progress towards closing in ${dealRecord.stage} stage.`,
      });
    }

    if (previousCommitments.length > 0 || openActionItems.length > 0) {
      suggestedAgenda.push({
        topic: "Review Prior Commitments & Action Items",
        durationMins: 10,
        rationale: "Verify deliverables promised in earlier interactions.",
      });
    }

    suggestedAgenda.push({
      topic: "Next Steps & Mutual Action Plan",
      durationMins: 10,
      rationale: "Confirm owners and milestone dates for moving forward.",
    });

    const openQuestions: string[] = [
      "What are the top decision criteria for your team in the current quarter?",
      "Are there any technical blockers or security requirements we should address next?",
    ];

    return {
      meetingContext: {
        title: meetingTitle,
        scheduledStartTime,
        lead: leadRecord
          ? {
              id: leadRecord.id,
              name: leadRecord.name,
              company: leadRecord.company,
              email: leadRecord.email,
              status: leadRecord.status,
            }
          : null,
        account: companyRecord
          ? {
              id: companyRecord.id,
              name: companyRecord.name,
              industry: companyRecord.industry,
              website: companyRecord.website,
            }
          : null,
        customer: customerRecord
          ? {
              id: customerRecord.id,
              name: customerRecord.name,
              email: customerRecord.email,
              phone: customerRecord.phone,
              lifecycleState: customerRecord.lifecycleState,
            }
          : null,
        deal: dealRecord
          ? {
              id: dealRecord.id,
              name: dealRecord.name,
              stage: dealRecord.stage,
              amount: dealRecord.amount,
              currency: dealRecord.currency,
              closeDate: dealRecord.closeDate,
            }
          : null,
        stakeholders,
      },
      observedFacts: {
        recentActivities,
        previousCommitments,
        openActionItems,
        knownRisks,
      },
      derivedContext: {
        dealHealth,
        engagementVelocity,
        talkingPoints,
      },
      recommendations: {
        suggestedAgenda,
        openQuestions,
      },
    };
  }
}

export const meetingPreparationService = new MeetingPreparationService();
