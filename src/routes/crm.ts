import { Router } from "express";
import { prisma } from "../lib/prisma";
import { ActivityEntityType, DealStage, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { getLeadScores } from "../services/leadScore.service";
import { getActiveProvider } from "../services/aiProviderService";
import { communicationIntelligenceService } from "../services/ai/communicationIntelligence.service";
import { whatsAppAiContextService } from "../services/ai/whatsAppAiContext.service";
import { apiRateLimiter } from "../middleware/rateLimit";
import { getActivityTimeline } from "../services/activityTimeline.service";
import { sanitizeActivityMessage } from "../services/timeline.mapper";
import { requireAuth, requireOrganization } from "../middleware/auth";

export const crmRouter = Router();

const aiContextQuerySchema = z.object({
  includeClosedDeals: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => val === "true"),
});

/**
 * @openapi
 * /crm/search:
 *   get:
 *     tags: [CRM]
 *     summary: Global search across CRM, Projects, Finance, Meetings, Tasks, Documents, and Calls
 *     description: |
 *       Performs a global search across multiple modules within the authenticated user's organization.
 *
 *       Supported entities:
 *       - Leads (name, email, phone, company)
 *       - Deals (name)
 *       - Contacts (name, email, phone)
 *       - Companies (name)
 *       - Projects (name, description)
 *       - Invoices (client name)
 *       - Payments (Razorpay Order ID, Razorpay Payment ID)
 *       - Meetings (title, location)
 *       - Tasks (title, description)
 *       - Documents (file name)
 *       - Calls (notes, transcript)
 *
 *       Supports filtering by entity type and paginated results.
 *
 *       Every result contains:
 *       - type (entity type)
 *       - data (entity object)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         required: true
 *         description: Search keyword.
 *         schema:
 *           type: string
 *           example: john
 *
 *       - in: query
 *         name: type
 *         required: false
 *         description: Filter search by entity type.
 *         schema:
 *           type: string
 *           enum:
 *             - lead
 *             - deal
 *             - contact
 *             - company
 *             - project
 *             - invoice
 *             - payment
 *             - meeting
 *             - task
 *             - document
 *             - call
 *
 *       - in: query
 *         name: page
 *         required: false
 *         description: Page number.
 *         schema:
 *           type: integer
 *           default: 1
 *           minimum: 1
 *
 *       - in: query
 *         name: limit
 *         required: false
 *         description: Number of results per page.
 *         schema:
 *           type: integer
 *           default: 10
 *           minimum: 1
 *           maximum: 100
 *
 *     responses:
 *       200:
 *         description: Search completed successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 results:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       type:
 *                         type: string
 *                         enum:
 *                           - lead
 *                           - deal
 *                           - contact
 *                           - company
 *                           - project
 *                           - invoice
 *                           - payment
 *                           - meeting
 *                           - task
 *                           - document
 *                           - call
 *                       data:
 *                         type: object
 *
 *                 facets:
 *                   type: object
 *                   properties:
 *                     lead:
 *                       type: integer
 *                     deal:
 *                       type: integer
 *                     contact:
 *                       type: integer
 *                     company:
 *                       type: integer
 *                     project:
 *                       type: integer
 *                     invoice:
 *                       type: integer
 *                     payment:
 *                       type: integer
 *                     meeting:
 *                       type: integer
 *                     task:
 *                       type: integer
 *                     document:
 *                       type: integer
 *                     call:
 *                       type: integer
 *
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     total:
 *                       type: integer
 *                     hasNextPage:
 *                       type: boolean
 *
 *             example:
 *               results:
 *                 - type: lead
 *                   data:
 *                     id: cms123
 *                     name: John Doe
 *                 - type: task
 *                   data:
 *                     id: cmt123
 *                     title: Follow up with client
 *                 - type: document
 *                   data:
 *                     id: cmd123
 *                     fileName: proposal.pdf
 *                 - type: call
 *                   data:
 *                     id: cmc123
 *                     notes: Discussed pricing
 *
 *               facets:
 *                 lead: 2
 *                 deal: 1
 *                 contact: 0
 *                 company: 1
 *                 project: 1
 *                 invoice: 0
 *                 payment: 1
 *                 meeting: 1
 *                 task: 2
 *                 document: 1
 *                 call: 3
 *
 *               pagination:
 *                 page: 1
 *                 limit: 10
 *                 total: 13
 *                 hasNextPage: true
 *
 *       400:
 *         description: Organization missing or query parameter is invalid.
 *         content:
 *           application/json:
 *             example:
 *               message: Query is required
 *
 *       401:
 *         description: Unauthorized.
 *
 *       500:
 *         description: Internal server error.
 */
crmRouter.get("/search", requireAuth, requireOrganization, apiRateLimiter, async (req, res, next) => {
  try {
    const user = req.user!;

    const q = String(req.query.q ?? "").trim();
    const type = String(req.query.type ?? "").toLowerCase();
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 100);

    if (!user.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    if (!q) {
      return res.status(400).json({ message: "Query is required" });
    }

    const organizationId = user.organizationId;

    const shouldSearch = (entity: string) => !type || type === entity;

    const [
      leads,
      deals,
      contacts,
      companies,
      projects,
      invoices,
      payments,
      meetings,
      tasks,
      documents,
      calls,
    ] = await Promise.all([
      shouldSearch("lead")
        ? prisma.lead.findMany({
            where: {
              organizationId,
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
                { company: { contains: q, mode: "insensitive" } },
              ],
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("deal")
        ? prisma.deal.findMany({
            where: {
              organizationId,
              name: { contains: q, mode: "insensitive" },
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("contact")
        ? prisma.contact.findMany({
            where: {
              organizationId,
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
              ],
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("company")
        ? prisma.company.findMany({
            where: {
              organizationId,
              name: { contains: q, mode: "insensitive" },
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("project")
        ? prisma.project.findMany({
            where: {
              organizationId,
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
              ],
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("invoice")
        ? prisma.invoice.findMany({
            where: {
              organizationId,
              clientName: { contains: q, mode: "insensitive" },
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("payment")
        ? prisma.payment.findMany({
            where: {
              invoice: {
                organizationId,
              },
              OR: [
                {
                  razorpayOrderId: {
                    contains: q,
                    mode: "insensitive",
                  },
                },
                {
                  razorpayPaymentId: {
                    contains: q,
                    mode: "insensitive",
                  },
                },
              ],
            },
            select: {
              id: true,
              razorpayOrderId: true,
              razorpayPaymentId: true,
              amount: true,
              currency: true,
              status: true,
              paidAt: true,
              invoice: {
                select: {
                  id: true,
                  clientName: true,
                },
              },
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("meeting")
        ? prisma.meeting.findMany({
            where: {
              organizationId,
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { location: { contains: q, mode: "insensitive" } },
              ],
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("task")
        ? prisma.task.findMany({
            where: {
              organizationId,
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
              ],
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("document")
        ? prisma.fileUpload.findMany({
            where: {
              organizationId,
              fileName: {
                contains: q,
                mode: "insensitive",
              },
            },
            take: 5,
          })
        : Promise.resolve([]),

      shouldSearch("call")
        ? prisma.call.findMany({
            where: {
              organizationId,
              OR: [
                {
                  notes: {
                    contains: q,
                    mode: "insensitive",
                  },
                },
                {
                  transcriptText: {
                    contains: q,
                    mode: "insensitive",
                  },
                },
              ],
            },
            include: {
              contact: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
            take: 5,
          })
        : Promise.resolve([]),
    ]);

    const results = [
      ...leads.map((l) => ({ type: "lead", data: l })),
      ...deals.map((d) => ({ type: "deal", data: d })),
      ...contacts.map((c) => ({ type: "contact", data: c })),
      ...companies.map((c) => ({ type: "company", data: c })),
      ...projects.map((p) => ({ type: "project", data: p })),
      ...invoices.map((i) => ({ type: "invoice", data: i })),
      ...payments.map((p) => ({ type: "payment", data: p })),
      ...meetings.map((m) => ({ type: "meeting", data: m })),
      ...tasks.map((t) => ({ type: "task", data: t })),
      ...documents.map((d) => ({ type: "document", data: d })),
      ...calls.map((c) => ({ type: "call", data: c })),
    ];

    const facets = {
      lead: leads.length,
      deal: deals.length,
      contact: contacts.length,
      company: companies.length,
      project: projects.length,
      invoice: invoices.length,
      payment: payments.length,
      meeting: meetings.length,
      task: tasks.length,
      document: documents.length,
      call: calls.length,
    };

    const total = results.length;
    const paginatedResults = results.slice(
      (page - 1) * limit,
      page * limit
    );

    return res.json({
      results: paginatedResults,
      facets,
      pagination: {
        page,
        limit,
        total,
        hasNextPage: page * limit < total,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /crm/ai-context:
 *   get:
 *     tags: [CRM]
 *     summary: Get AI context summary with recommendations
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: includeClosedDeals
 *         schema:
 *           type: string
 *           enum: [true, false]
 *     responses:
 *       200:
 *         description: AI context fetched successfully
 *       400:
 *         description: Invalid query params
 *       401:
 *         description: Unauthorized
 */
crmRouter.get("/ai-context", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { includeClosedDeals = false } = aiContextQuerySchema.parse(req.query);
    const now = new Date();

    const dealFilter = includeClosedDeals
      ? {}
      : { stage: { notIn: [DealStage.WON, DealStage.LOST, DealStage.DEAD] } };

    const [leadCount, pipelineAgg, overdueTasks, topLeads] = await Promise.all([
      prisma.lead.count({ where: { organizationId } }),
      prisma.deal.aggregate({
        where: { organizationId, ...dealFilter },
        _sum: { amount: true },
      }),
      prisma.task.count({
        where: { organizationId, dueDate: { lt: now }, status: { not: TaskStatus.DONE } },
      }),
      getLeadScores(organizationId),
    ]);

    const top5Leads = topLeads.slice(0, 5).map((l) => ({
      id: l.lead.id,
      name: l.lead.name,
      status: l.lead.status,
      score: l.score.total,
      scoreBreakdown: l.score,
    }));

    const pipelineValue = pipelineAgg._sum.amount || 0;

    let aiRecommendation: string;
    try {
      const ai = getActiveProvider();
      aiRecommendation = await ai.chat(
        [{
          role: "user",
          content: `CRM snapshot:
- Total leads: ${leadCount}
- Pipeline value: $${pipelineValue}
- Overdue tasks: ${overdueTasks}
- Top leads: ${top5Leads.map((l) => `${l.name} (score: ${l.score}, status: ${l.status})`).join(", ")}

Give 3 specific next-action recommendations for the sales team based on this data.`,
        }],
        `You are a CRM sales coach. Give concise, actionable recommendations. Format as a numbered list.`
      );
    } catch {
      aiRecommendation = [
        `1. Prioritize follow-ups with top-scored leads (${top5Leads.map((l) => l.name).join(", ") || "active leads"}).`,
        `2. Resolve ${overdueTasks} overdue task(s) to prevent pipeline slippage.`,
        `3. Review active deals contributing to the $${pipelineValue} pipeline value and schedule next touchpoints.`,
      ].join("\n");
    }

    return res.json({
      leadCount,
      pipelineValue,
      overdueTasks,
      topScoredLeads: top5Leads,
      aiRecommendations: aiRecommendation,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /crm/timeline/{leadId}:
 *   get:
 *     tags: [CRM]
 *     summary: Get lead timeline
 *     description: Returns a unified timeline for a lead including activities, emails, calls, meetings, WhatsApp messages, and lead notes.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Timeline fetched successfully
 *       404:
 *         description: Lead not found
 */
crmRouter.get("/timeline/:leadId", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { leadId } = req.params;

    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { id: true },
    });

    if (!lead) {
      return res.status(404).json({ message: "Lead not found" });
    }

    const timeline = await getActivityTimeline(organizationId, {
      entityType: ActivityEntityType.LEAD,
      entityId: leadId,
      limit: 20,
    });

    return res.status(200).json({ success: true, ...timeline });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /crm/activity/{leadId}:
 *   get:
 *     tags: [CRM]
 *     summary: Get lead activity feed
 *     description: Returns recent activity records for a specific lead.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Activity feed fetched successfully
 *       404:
 *         description: Lead not found
 */
crmRouter.get("/activity/:leadId", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { leadId } = req.params;

    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { id: true },
    });

    if (!lead) {
      return res.status(404).json({ message: "Lead not found" });
    }

    const activities = await prisma.activity.findMany({
      where: {
        organizationId,
        entityType: ActivityEntityType.LEAD,
        entityId: leadId,
      },
      include: {
        createdBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 20,
    });

    const sanitized = activities.map((a) => ({
      ...a,
      message: sanitizeActivityMessage(a.message),
    }));

    return res.status(200).json({ success: true, data: sanitized });
  } catch (err) {
    return next(err);
  }
});

// ─── LEAD AI SUMMARY ──────────────────────────────────

/**
 * @openapi
 * /crm/leads/{id}/ai-summary:
 *   post:
 *     tags: [CRM]
 *     summary: Generate AI summary for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: AI summary generated
 */
crmRouter.post("/leads/:id/ai-summary", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { id } = req.params;

    const lead = await prisma.lead.findFirst({
      where: { id, organizationId },
      select: {
        id: true,
        name: true,
        company: true,
        status: true,
        source: true,
        phone: true,
        email: true,
        emails: { select: { id: true } },
        meetings: { select: { id: true, title: true } },
        activities: {
          select: { type: true, message: true, createdAt: true },
          take: 5,
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!lead) return res.status(404).json({ message: "Lead not found" });

    const waContext = await whatsAppAiContextService.getWhatsAppContextForEntity(
      organizationId,
      { leadId: lead.id, phoneNumber: lead.phone },
      { maxTotalMessages: 15, maxTotalChars: 2500 }
    );

    let aiSummary: string;
    try {
      const ai = getActiveProvider();
      aiSummary = await ai.chat(
        [{
          role: "user",
          content: `Summarize this lead:
Name: ${lead.name}
Company: ${lead.company ?? "N/A"}
Status: ${lead.status}
Source: ${lead.source ?? "N/A"}
Emails: ${lead.emails.length}
Meetings: ${lead.meetings.length}
Recent activities: ${lead.activities.map((a) => a.message).join(", ") || "None"}
WhatsApp messages (${waContext.totalMessagesRetrieved}): ${waContext.formattedTranscript}

Write a 3-4 sentence summary of this lead's engagement and potential.`,
        }],
        `You are a CRM analyst. Summarize leads concisely for sales reps.`
      );
    } catch {
      aiSummary = `${lead.name}${lead.company ? ` (${lead.company})` : ""} is currently in ${lead.status} status (source: ${lead.source ?? "Direct"}). Engagement includes ${lead.emails.length} email(s), ${lead.meetings.length} meeting(s), and ${waContext.totalMessagesRetrieved} WhatsApp message(s). ${lead.activities[0]?.message ? `Latest activity: ${lead.activities[0].message}.` : "Follow up to advance qualification."}`;
    }

    return res.json({ leadId: id, aiSummary });
  } catch (err) {
    return next(err);
  }
});

// ─── LEAD NEXT ACTION ─────────────────────────────────

/**
 * @openapi
 * /crm/leads/{id}/next-action:
 *   post:
 *     tags: [CRM]
 *     summary: Get AI next-action recommendation for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Next action recommendation
 */
crmRouter.post("/leads/:id/next-action", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { id } = req.params;

    const lead = await prisma.lead.findFirst({
      where: { id, organizationId },
      select: {
        id: true,
        name: true,
        company: true,
        status: true,
        phone: true,
        email: true,
        emails: { select: { id: true } },
        meetings: { select: { id: true } },
        activities: {
          select: { type: true, message: true, createdAt: true },
          take: 5,
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!lead) return res.status(404).json({ message: "Lead not found" });

    const waContext = await whatsAppAiContextService.getWhatsAppContextForEntity(
      organizationId,
      { leadId: lead.id, phoneNumber: lead.phone },
      { maxTotalMessages: 10, maxTotalChars: 2000 }
    );

    let nextAction: string;
    try {
      const ai = getActiveProvider();
      nextAction = await ai.chat(
        [{
          role: "user",
          content: `Based on this lead data, recommend the single best next action:
Name: ${lead.name}
Status: ${lead.status}
Emails sent: ${lead.emails.length}
Meetings held: ${lead.meetings.length}
Last activity: ${lead.activities[0]?.message ?? "None"}
Recent WhatsApp messages: ${waContext.formattedTranscript}

Give one specific, actionable recommendation with a reason why.`,
        }],
        `You are a sales coach. Give one clear next-action recommendation for a sales rep.`
      );
    } catch {
      nextAction =
        waContext.totalMessagesRetrieved > 0
          ? `Follow up with ${lead.name} on WhatsApp to address their recent messages and schedule a discovery call.`
          : lead.meetings.length === 0
          ? `Schedule an introductory discovery call with ${lead.name} to qualify requirements and timeline.`
          : `Send a follow-up summary to ${lead.name} confirming next steps from the recent interaction.`;
    }

    return res.json({ leadId: id, nextAction });
  } catch (err) {
    return next(err);
  }
});

// ─── DEAL AI SUMMARY ──────────────────────────────────

/**
 * @openapi
 * /crm/deals/{id}/ai-summary:
 *   post:
 *     tags: [CRM]
 *     summary: Generate AI summary for a deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: AI summary generated
 */
crmRouter.post("/deals/:id/ai-summary", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { id } = req.params;

    const deal = await prisma.deal.findFirst({
      where: { id, organizationId },
      include: {
        contact: { select: { name: true, email: true } },
        dealNotes: {
          select: { note: true, createdAt: true },
          take: 5,
          orderBy: { createdAt: "desc" },
        },
        activities: {
          select: { type: true, message: true, createdAt: true },
          take: 5,
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!deal) return res.status(404).json({ message: "Deal not found" });

    const waContext = await whatsAppAiContextService.getWhatsAppContextForEntity(
      organizationId,
      { dealId: deal.id, contactId: deal.contactId, leadId: deal.leadId },
      { maxTotalMessages: 15, maxTotalChars: 2500 }
    );

    let aiSummary: string;
    try {
      const ai = getActiveProvider();
      aiSummary = await ai.chat(
        [{
          role: "user",
          content: `Summarize this deal:
Name: ${deal.name}
Stage: ${deal.stage}
Amount: $${deal.amount} ${deal.currency}
Contact: ${deal.contact?.name ?? "N/A"}
Recent notes: ${deal.dealNotes.map((n) => n.note).join(", ") || "None"}
Recent activities: ${deal.activities.map((a) => a.message).join(", ") || "None"}
WhatsApp messages (${waContext.totalMessagesRetrieved}): ${waContext.formattedTranscript}

Write a 3-4 sentence summary of this deal's current state and likelihood to close.`,
        }],
        `You are a CRM analyst. Summarize deals concisely for sales managers.`
      );
    } catch {
      aiSummary = `Deal "${deal.name}" is currently at the ${deal.stage} stage valued at ${deal.amount} ${deal.currency} (Primary contact: ${deal.contact?.name ?? "N/A"}). There are ${deal.dealNotes.length} recent note(s), ${deal.activities.length} recorded activity item(s), and ${waContext.totalMessagesRetrieved} WhatsApp message(s). ${deal.dealNotes[0]?.note ? `Latest note: ${deal.dealNotes[0].note}.` : "Focus on confirming decision criteria to progress the opportunity."}`;
    }

    return res.json({ dealId: id, aiSummary });
  } catch (err) {
    return next(err);
  }
});

// ─── DEAL NEXT ACTION ─────────────────────────────────

/**
 * @openapi
 * /crm/deals/{id}/next-action:
 *   post:
 *     tags: [CRM]
 *     summary: Get AI next-action recommendation for a deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Next action recommendation
 */
crmRouter.post("/deals/:id/next-action", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { id } = req.params;

    const deal = await prisma.deal.findFirst({
      where: { id, organizationId },
      include: {
        contact: { select: { name: true, email: true } },
        dealNotes: {
          select: { note: true, createdAt: true },
          take: 3,
          orderBy: { createdAt: "desc" },
        },
        activities: {
          select: { type: true, message: true, createdAt: true },
          take: 3,
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!deal) return res.status(404).json({ message: "Deal not found" });

    const waContext = await whatsAppAiContextService.getWhatsAppContextForEntity(
      organizationId,
      { dealId: deal.id, contactId: deal.contactId, leadId: deal.leadId },
      { maxTotalMessages: 10, maxTotalChars: 2000 }
    );

    let nextAction: string;
    try {
      const ai = getActiveProvider();
      nextAction = await ai.chat(
        [{
          role: "user",
          content: `Based on this deal, recommend the single best next action:
Name: ${deal.name}
Stage: ${deal.stage}
Amount: $${deal.amount} ${deal.currency}
Contact: ${deal.contact?.name ?? "N/A"}
Last note: ${deal.dealNotes[0]?.note ?? "None"}
Last activity: ${deal.activities[0]?.message ?? "None"}
Recent WhatsApp messages: ${waContext.formattedTranscript}

Give one specific, actionable recommendation with a reason why.`,
        }],
        `You are a sales coach. Give one clear next-action recommendation for closing this deal.`
      );
    } catch {
      nextAction = `Schedule a stakeholder alignment check-in with ${deal.contact?.name ?? "the primary contact"} to advance "${deal.name}" from ${deal.stage} to the next stage.`;
    }

    return res.json({ dealId: id, nextAction });
  } catch (err) {
    return next(err);
  }
});

// ─── CROSS-CHANNEL AI COMMUNICATION INTELLIGENCE ───

/**
 * @openapi
 * /crm/communication-intelligence/{leadId}:
 *   get:
 *     tags: [CRM]
 *     summary: Get cross-channel communication intelligence for a lead
 *     description: |
 *       Aggregates communication history (WhatsApp, Email, Calls, Meetings, internal notes,
 *       and tasks) from the last 60 days for the given lead and generates AI-derived
 *       intelligence: buying probability, risk indicators, recommended next action,
 *       suggested follow-up date, pending commitments, and a communication summary.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Communication intelligence payload
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 intent:
 *                   type: string
 *                   enum: [HIGH_INTENT, EXPLORATORY, PRICE_SHOPPING, STALLED]
 *                 intentExplanation:
 *                   type: string
 *                 mood:
 *                   type: string
 *                   enum: [ENTHUSIASTIC, SATISFIED, NEUTRAL, FRUSTRATED, ANXIOUS]
 *                 moodDrivers:
 *                   type: string
 *                 buyingProbability:
 *                   type: number
 *                   description: 0-100 lead score / buying probability
 *                 probabilityFactors:
 *                   type: array
 *                   items:
 *                     type: string
 *                 urgency:
 *                   type: string
 *                   enum: [CRITICAL, HIGH, MEDIUM, LOW]
 *                 urgencyTriggers:
 *                   type: string
 *                 risk:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       riskLevel:
 *                         type: string
 *                         enum: [HIGH, MEDIUM, LOW]
 *                       description:
 *                         type: string
 *                       sourceChannel:
 *                         type: string
 *                         enum: [CALL, WHATSAPP, EMAIL, MEETING]
 *                 keyDates:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       date:
 *                         type: string
 *                       event:
 *                         type: string
 *                       significance:
 *                         type: string
 *                 objections:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       objection:
 *                         type: string
 *                       channel:
 *                         type: string
 *                         enum: [CALL, WHATSAPP, EMAIL]
 *                       status:
 *                         type: string
 *                         enum: [UNRESOLVED, ADDRESSED]
 *                 missedOpportunities:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       description:
 *                         type: string
 *                       detectedAt:
 *                         type: string
 *                 nextBestAction:
 *                   type: object
 *                   properties:
 *                     actionTitle:
 *                       type: string
 *                     detailedRationale:
 *                       type: string
 *                     recommendedChannel:
 *                       type: string
 *                       enum: [CALL, WHATSAPP, EMAIL, MEETING]
 *                     priority:
 *                       type: string
 *                       enum: [URGENT, NORMAL]
 *                 suggestedFollowUp:
 *                   type: object
 *                   description: Recommended date/timeframe for the next follow-up
 *                   properties:
 *                     date:
 *                       type: string
 *                     reason:
 *                       type: string
 *                 pendingCommitments:
 *                   type: array
 *                   description: Unanswered questions or outstanding commitments from either side
 *                   items:
 *                     type: object
 *                     properties:
 *                       description:
 *                         type: string
 *                       raisedBy:
 *                         type: string
 *                         enum: [CLIENT, REP]
 *                       channel:
 *                         type: string
 *                         enum: [CALL, WHATSAPP, EMAIL, MEETING]
 *                       detectedAt:
 *                         type: string
 *                 summary:
 *                   type: string
 *                   description: Concise summary of the overall communication history and current relationship state
 *       400:
 *         description: Organization missing or invalid leadId
 *       404:
 *         description: Lead not found
 *       502:
 *         description: Communication intelligence generation failed (AI service error)
 */
crmRouter.get("/communication-intelligence/:leadId", requireAuth, requireOrganization, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;
    const { leadId } = req.params;

    if (!leadId || typeof leadId !== "string") {
      return res.status(400).json({ message: "A valid leadId is required" });
    }

    const sixtyDaysAgo = new Date();
    sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        status: true,
        budget: true,
        emails: {
          where: { createdAt: { gte: sixtyDaysAgo } },
          orderBy: { createdAt: "desc" },
          take: 20
        },
        meetings: {
          orderBy: { startTime: "desc" },
          take: 10
        },
        whatsappConversations: {
          include: {
            messages: {
              where: { createdAt: { gte: sixtyDaysAgo } },
              orderBy: { createdAt: "desc" },
              take: 30
            }
          }
        },
        notes: {
          orderBy: { createdAt: "desc" },
          take: 20
        },
        tasks: {
          orderBy: { createdAt: "desc" },
          take: 20
        }
      }
    });

    if (!lead) return res.status(404).json({ message: "Lead not found" });

    // Fetch Calls if lead has a phone number by mapping through Contact
    let calls: any[] = [];
    if (lead.phone) {
      const contacts = await prisma.contact.findMany({
        where: { organizationId, phone: lead.phone }
      });
      if (contacts.length > 0) {
        const contactIds = contacts.map(c => c.id);
        calls = await prisma.call.findMany({
          where: { organizationId, contactId: { in: contactIds }, createdAt: { gte: sixtyDaysAgo } },
          include: { callNotes: true },
          orderBy: { createdAt: "desc" },
          take: 20
        });
      }
    }

    const leadProfile = `Name: ${lead.name}, Phone: ${lead.phone || "N/A"}, Email: ${lead.email || "N/A"}, Status: ${lead.status}, Budget: ${lead.budget || "N/A"}`;

    const emailThreads = lead.emails.map(e => `[${e.createdAt.toISOString()}] Subject: ${e.subject} | Status: ${e.status}`).join("\n");

    const meetingNotes = lead.meetings.map(m => `[${m.startTime.toISOString()}] Title: ${m.title}`).join("\n");

    const waContext = await whatsAppAiContextService.getWhatsAppContextForEntity(
      organizationId,
      { leadId: lead.id, phoneNumber: lead.phone },
      { daysWindow: 60, maxTotalMessages: 30, maxTotalChars: 5000 }
    );

    const fallbackWhatsappSignals = lead.whatsappConversations
      .flatMap((c) =>
        c.messages.map(
          (m) =>
            `[${m.createdAt.toISOString()}] ${m.direction}: ${whatsAppAiContextService.formatMessageText(m, 500)}`
        )
      )
      .join("\n");

    const whatsappSignals = waContext.hasConversations
      ? waContext.formattedTranscript
      : fallbackWhatsappSignals;

    const callTranscripts = calls.map(c => `[${c.createdAt.toISOString()}] Duration: ${c.duration}s, Outcome: ${c.outcome}, Notes: ${c.notes || c.transcriptText || "None"}`).join("\n");

    const internalNotes = lead.notes.map(n => `[${n.createdAt.toISOString()}] ${n.note}`).join("\n");

    const tasksText = lead.tasks.map(t => `[${t.createdAt.toISOString()}] ${t.title} - Status: ${t.status}${t.dueDate ? `, Due: ${t.dueDate.toISOString()}` : ""}`).join("\n");

    const intelligence = await communicationIntelligenceService.aggregateCrossChannelSignals(
      leadProfile,
      callTranscripts || "No recent calls",
      whatsappSignals || "No recent WhatsApp messages",
      emailThreads || "No recent emails",
      meetingNotes || "No recent meetings",
      internalNotes || "No internal notes",
      tasksText || "No open tasks"
    );

    if (!intelligence) {
      return res.status(502).json({
        message: "Communication intelligence generation failed. Please try again shortly.",
      });
    }

    return res.json(intelligence);
  } catch (err) {
    return next(err);
  }
});