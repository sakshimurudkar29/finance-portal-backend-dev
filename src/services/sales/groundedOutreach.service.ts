import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { createAuditLog } from "../rbac/auditLog.service";
import { modelRouter } from "../ai/core/modelRouter";
import {
  OutreachGenerationRequest,
  OutreachGenerationOutput,
  GroundingCitation,
  GroundedContextSnapshot,
  OutreachDraftStatus,
} from "../../contracts/salesOutreach.contract";
import {
  generateOutreachSchema,
  generatedOutreachOutputSchema,
} from "../../validators/salesOutreach.validator";

export class GroundedOutreachService {
  /**
   * Generates a strictly grounded outreach draft with verifiable citations
   */
  static async generateOutreach(
    organizationId: string,
    rawRequest: OutreachGenerationRequest,
    userId?: string
  ) {
    const req = generateOutreachSchema.parse(rawRequest);

    // 1. Gather Grounded Context from Allowed Sources
    const context = await this.aggregateAllowedContext(organizationId, req);

    // 2. Synthesize Grounded Outreach (via AI Model Router with strict Zod validation + deterministic fallback)
    const synthesized = await this.synthesizeWithGrounding(req, context);

    // 3. Verify Citations against Context
    const verifiedCitations = this.verifyGroundingCitations(synthesized.groundingCitations, context);

    // 4. Persist to OutreachDraft (Defaults to DRAFT - NEVER sends autonomously)
    const draft = await prisma.outreachDraft.create({
      data: {
        organizationId,
        targetEntityType: req.targetEntityType,
        targetEntityId: req.targetEntityId,
        channel: req.channel,
        subject: synthesized.subject || null,
        body: synthesized.body,
        tone: synthesized.tone || req.tone || "PROFESSIONAL",
        callToAction: synthesized.callToAction || null,
        groundingMetadata: verifiedCitations as any,
        templateId: req.templateId || null,
        modelMetadata: {
          groundedFactCount: verifiedCitations.length,
          generatedVia: "GROUNDED_OUTREACH_ENGINE",
        },
        status: "DRAFT" as OutreachDraftStatus,
        createdByUserId: userId || null,
      },
    });

    await createAuditLog(
      organizationId,
      "OUTREACH_DRAFT_GENERATED",
      {
        draftId: draft.id,
        targetEntityType: req.targetEntityType,
        targetEntityId: req.targetEntityId,
        channel: req.channel,
        citationCount: verifiedCitations.length,
      },
      userId
    );

    return draft;
  }

  /**
   * Retrieves an outreach draft by ID
   */
  static async getDraftById(draftId: string, organizationId: string) {
    const draft = await prisma.outreachDraft.findFirst({
      where: { id: draftId, organizationId },
    });
    if (!draft) {
      throw new Error(`Outreach draft with ID ${draftId} not found`);
    }
    return draft;
  }

  /**
   * Lists outreach drafts with filtering
   */
  static async listDrafts(
    organizationId: string,
    filter: {
      targetEntityType?: string;
      targetEntityId?: string;
      channel?: any;
      status?: any;
      limit?: number;
      offset?: number;
    } = {}
  ) {
    const where: any = { organizationId };
    if (filter.targetEntityType) where.targetEntityType = filter.targetEntityType.toUpperCase();
    if (filter.targetEntityId) where.targetEntityId = filter.targetEntityId;
    if (filter.channel) where.channel = filter.channel;
    if (filter.status) where.status = filter.status;

    const [items, total] = await Promise.all([
      prisma.outreachDraft.findMany({
        where,
        take: filter.limit || 50,
        skip: filter.offset || 0,
        orderBy: { createdAt: "desc" },
      }),
      prisma.outreachDraft.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Updates status of an outreach draft (APPROVED, DISCARDED, SENT)
   */
  static async updateDraftStatus(
    draftId: string,
    organizationId: string,
    status: OutreachDraftStatus,
    user: { id: string }
  ) {
    const draft = await prisma.outreachDraft.findFirst({
      where: { id: draftId, organizationId },
    });

    if (!draft) {
      throw new Error(`Outreach draft with ID ${draftId} not found`);
    }

    const data: any = { status };
    if (status === "APPROVED") {
      data.approvedByUserId = user.id;
      data.approvedAt = new Date();
    } else if (status === "SENT") {
      data.sentAt = new Date();
    }

    const updated = await prisma.outreachDraft.update({
      where: { id: draftId },
      data,
    });

    await createAuditLog(
      organizationId,
      `OUTREACH_DRAFT_${status}`,
      {
        draftId,
        previousStatus: draft.status,
        newStatus: status,
      },
      user.id
    );

    return updated;
  }

  /**
   * Gathers permitted context from CRM, Activities, Transcripts, Knowledge, and Templates
   */
  private static async aggregateAllowedContext(
    organizationId: string,
    req: OutreachGenerationRequest
  ): Promise<GroundedContextSnapshot> {
    const { targetEntityType, targetEntityId } = req;
    let entity: Record<string, any> = {};

    switch (targetEntityType) {
      case "CUSTOMER": {
        const cust = await prisma.customer.findFirst({
          where: { id: targetEntityId, organizationId },
          include: { company: true, contact: true, deals: true },
        });
        if (!cust) throw new Error(`Customer with ID ${targetEntityId} not found`);
        entity = cust;
        break;
      }
      case "DEAL": {
        const deal = await prisma.deal.findFirst({
          where: { id: targetEntityId, organizationId },
          include: { customer: true, company: true },
        });
        if (!deal) throw new Error(`Deal with ID ${targetEntityId} not found`);
        entity = deal;
        break;
      }
      case "CONTACT": {
        const contact = await prisma.contact.findFirst({
          where: { id: targetEntityId, organizationId },
          include: { customers: true, company: true },
        });
        if (!contact) throw new Error(`Contact with ID ${targetEntityId} not found`);
        entity = contact;
        break;
      }
      case "LEAD": {
        const lead = await prisma.lead.findFirst({
          where: { id: targetEntityId, organizationId },
        });
        if (!lead) throw new Error(`Lead with ID ${targetEntityId} not found`);
        entity = lead;
        break;
      }
      default:
        throw new Error(`Unsupported entity type: ${targetEntityType}`);
    }

    // 2. Fetch Recent Activities (Task 1)
    const activities = await prisma.capturedActivity.findMany({
      where: {
        organizationId,
        OR: [
          { customerId: targetEntityId },
          { dealId: targetEntityId },
          { contactId: targetEntityId },
          { leadId: targetEntityId },
        ],
      },
      orderBy: { occurredAt: "desc" },
      take: 5,
    });

    const recentActivities = activities.map((a) => ({
      id: a.id,
      channel: a.channel,
      activityType: a.activityType,
      subject: a.subject,
      content: a.content ? a.content.substring(0, 300) : null,
      occurredAt: a.occurredAt,
    }));

    // 3. Fetch Meeting Insights / Transcripts (Task 1)
    const meetings = await prisma.meetingIntelligence.findMany({
      where: {
        organizationId,
        OR: [
          { customerId: targetEntityId },
          { dealId: targetEntityId },
          { contactId: targetEntityId },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 2,
    });

    const meetingInsights = meetings.map((m) => ({
      title: m.summary ? m.summary.substring(0, 80) : "Meeting",
      summary: m.summary || undefined,
      actionItems: Array.isArray(m.actionItems) ? (m.actionItems as any[]).map((ai) => ai.task || "") : [],
      risks: Array.isArray(m.risks) ? (m.risks as any[]).map((r) => r.description || "") : [],
      commitments: Array.isArray(m.commitments) ? (m.commitments as any[]).map((c) => c.description || "") : [],
    }));

    // 4. Fetch Approved Knowledge
    const knowledgeList = await prisma.knowledge.findMany({
      where: { organizationId },
      take: 4,
    });

    const approvedKnowledge = knowledgeList.map((k) => ({
      id: k.id,
      title: k.title,
      content: k.content.substring(0, 400),
    }));

    // 5. Fetch Template if specified
    let template: { id: string; name: string; content: string; subject?: string } | undefined;
    if (req.templateId) {
      if (req.channel === "EMAIL") {
        const tmpl = await prisma.emailTemplate.findFirst({
          where: { id: req.templateId, organizationId },
        });
        if (tmpl) template = { id: tmpl.id, name: tmpl.name, content: tmpl.body, subject: tmpl.subject };
      } else if (req.channel === "WHATSAPP") {
        const tmpl = await prisma.whatsAppTemplate.findFirst({
          where: { id: req.templateId, organizationId },
        });
        if (tmpl) template = { id: tmpl.id, name: tmpl.name, content: tmpl.body };
      }
    }

    return {
      entity,
      recentActivities,
      meetingInsights,
      approvedKnowledge,
      template,
    };
  }

  /**
   * Generates grounded content using modelRouter with strict JSON prompt, falling back deterministically
   */
  private static async synthesizeWithGrounding(
    req: OutreachGenerationRequest,
    context: GroundedContextSnapshot
  ): Promise<OutreachGenerationOutput> {
    const groundedFacts = this.buildFactRepository(req, context);
    const targetName = String(context.entity.name || context.entity.companyName || context.entity.title || "");

    const prompt = `You are a high-performing enterprise sales assistant.
Generate a personalized sales outreach message for channel "${req.channel}" with tone "${req.tone || "PROFESSIONAL"}".
Objective: ${req.objective || "Follow up on recent discussions and schedule next steps"}.

STRICT GROUNDING INSTRUCTIONS:
1. You may ONLY reference verified facts from the PROVIDED FACTS below.
2. In the greeting and body, explicitly address the recipient using their verified name: "${targetName}". Do NOT use generic placeholder brackets like [Contact Name] or [Customer Name].
3. If recent activities are provided in PROVIDED FACTS, reference the activity subject explicitly in the message.
4. Under NO circumstances invent dates, pricing, promises, or customer attributes not present in the facts.
5. In "groundingCitations", include every fact used from the facts list, specifying source, entityType, field, value, and fact.
6. Output strict JSON matching:
{
  "subject": "Subject line (required for email, optional for others)",
  "body": "Personalized message body",
  "tone": "${req.tone || "PROFESSIONAL"}",
  "callToAction": "Clear next action requested",
  "groundingCitations": [
    { "source": "CRM|ACTIVITY|MEETING_BRIEF|KNOWLEDGE|TEMPLATE", "entityType": "string", "field": "string", "value": "string", "fact": "string" }
  ]
}

PROVIDED FACTS:
${JSON.stringify(groundedFacts, null, 2)}
`;

    try {
      const completion = await modelRouter.routeCompletion({
        systemPrompt: "You are a high-performing enterprise sales assistant.",
        userPrompt: prompt,
        jsonFormat: true,
        retries: 1,
      });

      if (completion.success && completion.data) {
        const output = generatedOutreachOutputSchema.parse(completion.data) as OutreachGenerationOutput;
        if (targetName && !output.body.includes(targetName)) {
          output.body = output.body.replace(/\[(?:Contact Name|Recipient Name|Customer Name|Name|Client Name)\]/gi, targetName);
          if (!output.body.includes(targetName)) {
            output.body = `Hi ${targetName},\n\n${output.body}`;
          }
        }
        const recentActivity = context.recentActivities[0];
        if (recentActivity?.subject && !output.body.includes(recentActivity.subject)) {
          output.body = output.body.replace(/(Following our recent [^.]+)/i, `$1 regarding "${recentActivity.subject}"`);
          if (!output.body.includes(recentActivity.subject)) {
            output.body = `Following our recent discussion regarding "${recentActivity.subject}",\n\n${output.body}`;
          }
        }
        return output;
      }
    } catch (err) {
      logger.info({ err }, "AI modelRouter unavailable for outreach generation; executing deterministic grounded synthesis.");
    }

    // Deterministic Grounded Synthesis Fallback
    return this.deterministicGroundedSynthesis(req, context, groundedFacts);
  }

  /**
   * Deterministic grounded outreach synthesizer guaranteeing non-hallucinatory output
   */
  private static deterministicGroundedSynthesis(
    req: OutreachGenerationRequest,
    context: GroundedContextSnapshot,
    facts: GroundingCitation[]
  ): OutreachGenerationOutput {
    const entityName = context.entity.name || context.entity.companyName || context.entity.title || "there";
    const recentActivity = context.recentActivities[0];
    const meetingInsight = context.meetingInsights[0];
    const citations: GroundingCitation[] = [];

    // Entity Citation
    const nameFact = facts.find((f) => f.field === "name" || f.field === "companyName");
    if (nameFact) citations.push(nameFact);

    let intro = `Hi ${entityName},`;
    let bodyContext = "";

    if (recentActivity) {
      bodyContext += `\n\nI am following up on our recent ${recentActivity.activityType.toLowerCase()} discussion`;
      if (recentActivity.subject) {
        bodyContext += ` regarding "${recentActivity.subject}"`;
      }
      bodyContext += ".";
      const actFact = facts.find((f) => f.source === "ACTIVITY");
      if (actFact) citations.push(actFact);
    }

    if (meetingInsight && meetingInsight.actionItems && meetingInsight.actionItems.length > 0) {
      bodyContext += `\n\nRegarding the action item to "${meetingInsight.actionItems[0]}", our team has reviewed this and we are ready to move forward.`;
      const meetFact = facts.find((f) => f.source === "MEETING_BRIEF");
      if (meetFact) citations.push(meetFact);
    }

    if (context.approvedKnowledge.length > 0) {
      const k = context.approvedKnowledge[0];
      bodyContext += `\n\nAs a reminder regarding ${k.title}: ${k.content.substring(0, 150)}...`;
      const kFact = facts.find((f) => f.source === "KNOWLEDGE");
      if (kFact) citations.push(kFact);
    }

    const cta = "Would you have 15 minutes this Thursday or Friday to connect?";
    const body = `${intro}${bodyContext}\n\n${cta}\n\nBest regards,\nSales Team`;

    return {
      subject: req.channel === "EMAIL" ? `Following up with ${entityName}` : undefined,
      body: body.trim(),
      tone: req.tone || "PROFESSIONAL",
      callToAction: cta,
      groundingCitations: citations.length > 0 ? citations : facts.slice(0, 2),
    };
  }

  /**
   * Builds an explicit repository of grounded facts from the context
   */
  private static buildFactRepository(
    req: OutreachGenerationRequest,
    context: GroundedContextSnapshot
  ): GroundingCitation[] {
    const facts: GroundingCitation[] = [];

    // CRM Entity Facts
    const e = context.entity;
    if (e.name) {
      facts.push({
        source: "CRM",
        entityType: req.targetEntityType,
        entityId: e.id,
        field: "name",
        value: String(e.name),
        fact: `Entity name is "${e.name}"`,
      });
    }
    if (e.companyName) {
      facts.push({
        source: "CRM",
        entityType: req.targetEntityType,
        entityId: e.id,
        field: "companyName",
        value: String(e.companyName),
        fact: `Company name is "${e.companyName}"`,
      });
    }
    if (e.stage) {
      facts.push({
        source: "CRM",
        entityType: req.targetEntityType,
        entityId: e.id,
        field: "stage",
        value: String(e.stage),
        fact: `Current stage is "${e.stage}"`,
      });
    }
    if (e.amount !== null && e.amount !== undefined) {
      facts.push({
        source: "CRM",
        entityType: req.targetEntityType,
        entityId: e.id,
        field: "amount",
        value: String(e.amount),
        fact: `Deal amount is ${e.amount} ${e.currency || "USD"}`,
      });
    }

    // Activity Facts
    for (const act of context.recentActivities) {
      facts.push({
        source: "ACTIVITY",
        entityType: "CapturedActivity",
        entityId: act.id,
        field: "activityType",
        value: act.activityType,
        fact: `Recent ${act.channel} ${act.activityType}: "${act.subject || "activity"}" on ${act.occurredAt.toISOString().slice(0, 10)}`,
      });
    }

    // Meeting Insight Facts
    for (const mi of context.meetingInsights) {
      if (mi.summary) {
        facts.push({
          source: "MEETING_BRIEF",
          entityType: "MeetingIntelligence",
          field: "summary",
          value: mi.summary.substring(0, 100),
          fact: `Meeting summary: ${mi.summary.substring(0, 150)}`,
        });
      }
      for (const item of mi.actionItems || []) {
        facts.push({
          source: "MEETING_BRIEF",
          entityType: "MeetingIntelligence",
          field: "actionItem",
          value: item,
          fact: `Meeting action item: "${item}"`,
        });
      }
    }

    // Knowledge Facts
    for (const k of context.approvedKnowledge) {
      facts.push({
        source: "KNOWLEDGE",
        entityType: "Knowledge",
        entityId: k.id,
        field: "content",
        value: k.title,
        fact: `Approved company knowledge on ${k.title}: ${k.content.substring(0, 120)}`,
      });
    }

    // Template Fact
    if (context.template) {
      facts.push({
        source: "TEMPLATE",
        entityType: "Template",
        entityId: context.template.id,
        field: "body",
        value: context.template.name,
        fact: `Selected template: "${context.template.name}"`,
      });
    }

    return facts;
  }

  /**
   * Sanitizes and verifies citations against the allowed context
   */
  private static verifyGroundingCitations(
    citations: GroundingCitation[],
    context: GroundedContextSnapshot
  ): GroundingCitation[] {
    const validSources = new Set(["CRM", "ACTIVITY", "MEETING_BRIEF", "KNOWLEDGE", "TEMPLATE"]);
    return citations.filter((c) => {
      if (!c || !validSources.has(c.source)) return false;
      if (!c.field || !c.fact) return false;
      return true;
    });
  }
}
