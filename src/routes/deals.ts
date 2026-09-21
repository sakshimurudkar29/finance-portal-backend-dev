import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { DealStage, Prisma, AutomationTrigger, OpportunityType, ChannelType } from "@prisma/client";
import { withActivityLog } from "../middleware/activityMiddleware";
import { Request, Response, NextFunction } from "express";
import { runAutomation } from "../services/automation.service";
import { notifyDealAssigned, notifyDealWon, notifyDealLost, notifyDealStageChanged } from "../services/notificationEvent.service";
import { validateDealRelations, } from "../services/relationshipValidation.service";
import { EnterpriseOpportunityService } from "../services/enterpriseOpportunity/enterpriseOpportunity.service";
import { bulkAssignSchema, bulkDealUpdateSchema, bulkDeleteSchema, } from "../validators/bulk.validator";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { logger } from "../shared/logger";


export const dealRouter = Router();

// VALIDATION SCHEMAS
const createDealSchema = z.object({
  name: z.string().min(1),
  amount: z.coerce.number(), // UPDATED
  stage: z.nativeEnum(DealStage),
  assignedToId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
  currency: z.string().optional().default("INR"),
  closeDate: z.string().optional().nullable(),
  opportunityType: z.nativeEnum(OpportunityType).optional().default(OpportunityType.NEW_BUSINESS),
  region: z.string().optional().nullable(),
  legalEntityId: z.string().optional().nullable(),
  channelType: z.nativeEnum(ChannelType).optional().default(ChannelType.DIRECT),
  partnerId: z.string().optional().nullable(),
  partnerName: z.string().optional().nullable(),
  partnerSplitPercentage: z.coerce.number().min(0).max(100).optional().default(0),
  parentSubscriptionId: z.string().optional().nullable(),
  productId: z.string().optional().nullable(),
  sharedOwners: z.array(
    z.object({
      userId: z.string().min(1),
      role: z.string().optional(),
      splitPercentage: z.number().min(0).max(100),
    })
  ).optional(),
});

const updateDealSchema = z.object({
  name: z.string().optional(),
  amount: z.coerce.number().optional(), // UPDATED
  stage: z.nativeEnum(DealStage).optional(),
  assignedToId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
  createClient: z.boolean().optional(),
  currency: z.string().optional(),
  closeDate: z.string().optional().nullable(),
  opportunityType: z.nativeEnum(OpportunityType).optional(),
  region: z.string().optional().nullable(),
  legalEntityId: z.string().optional().nullable(),
  channelType: z.nativeEnum(ChannelType).optional(),
  partnerId: z.string().optional().nullable(),
  partnerName: z.string().optional().nullable(),
  partnerSplitPercentage: z.coerce.number().min(0).max(100).optional(),
  parentSubscriptionId: z.string().optional().nullable(),
  productId: z.string().optional().nullable(),
  sharedOwners: z.array(
    z.object({
      userId: z.string().min(1),
      role: z.string().optional(),
      splitPercentage: z.number().min(0).max(100),
    })
  ).optional(),
});


// ADDED SCHEMAS
const assignDealSchema = z.object({
  assignedToId: z.string().min(1),
});

const dealNoteSchema = z.object({
  note: z.string().min(1),
});

// CREATE DEAL
/**
 * @openapi
 * /api/deals/create:
 *   post:
 *     tags: [Deals]
 *     summary: Create a deal
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - amount
 *               - stage
 *             properties:
 *               name:
 *                 type: string
 *               amount:
 *                 type: number
 *               stage:
 *                 type: string
 *                 enum: [NEW, WARM, HOT, DEAD, WON, LOST]
 *               assignedToId:
 *                 type: string
 *               contactId:
 *                 type: string
 *               companyId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Deal created
 */
dealRouter.post("/create",
  withActivityLog({
    entityType: "DEAL",
    type: "CREATED",
    message: (req: any, res: any) => `Deal "${res.name}" created`,
    getEntityId: (req: any, res: any) => res.id,
  })(
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = req.user!;

        if (!user.organizationId) {
          return next(AppError.badRequest("Organization ID missing"));
        }

        const input = createDealSchema.parse(req.body);

        await validateDealRelations(
          user.organizationId,
          input.contactId,
          input.companyId
        );

        // Validate Enterprise Opportunity relations & rules (BE-2 Day 5)
        await EnterpriseOpportunityService.validateEnterpriseDeal(user.organizationId, input);

        const deal = await prisma.deal.create({
          data: {
            name: input.name,
            amount: input.amount,
            stage: input.stage,
            assignedToId: input.assignedToId ?? null,
            contactId: input.contactId ?? null,
            companyId: input.companyId ?? null,
            organizationId: user.organizationId,
            sourceSystem: "CRM",
            currency: input.currency || "INR",
            closeDate: input.closeDate ? new Date(input.closeDate) : null,
            opportunityType: input.opportunityType,
            region: input.region ?? null,
            legalEntityId: input.legalEntityId ?? null,
            channelType: input.channelType,
            partnerId: input.partnerId ?? null,
            partnerName: input.partnerName ?? null,
            partnerSplitPercentage: input.partnerSplitPercentage ?? 0,
            parentSubscriptionId: input.parentSubscriptionId ?? null,
            productId: input.productId ?? null,
          },
        });

        // Persist shared owners if supplied (BE-2 Day 5)
        let sharedOwners: any[] = [];
        if (input.sharedOwners && input.sharedOwners.length > 0) {
          sharedOwners = await EnterpriseOpportunityService.syncSharedOwners(
            deal.id,
            user.organizationId,
            input.sharedOwners
          );
        }

       // Notify assignee about the new deal
        if (input.assignedToId && input.assignedToId !== user.userId) {
          await notifyDealAssigned({
            userId: input.assignedToId,
            organizationId: user.organizationId,
            dealId: deal.id,
            dealName: deal.name,
            actor: { id: user.userId },
          });
        }

        return res.status(201).json({ ...deal, sharedOwners });
      } catch (err) {
        return next(err);
      }
    })
);


// GET DEALS (PAGINATED + FILTERS)

/**
 * @openapi
 * /api/deals/get-deals:
 *   get:
 *     tags: [Deals]
 *     summary: Get deals
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: number
 *       - in: query
 *         name: stage
 *         schema:
 *           type: string
 *           enum: [NEW, WARM, HOT, DEAD, WON, LOST]
 *       - in: query
 *         name: owner
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Deals list
 */
dealRouter.get("/get-deals", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const schema = z.object({
      page: z.coerce.number().default(1),
      limit: z.coerce.number().max(1000).default(10),
      stage: z.nativeEnum(DealStage).optional(),
      owner: z.string().optional(),
      opportunityType: z.nativeEnum(OpportunityType).optional(),
      region: z.string().optional(),
      channelType: z.nativeEnum(ChannelType).optional(),
    });

    const { page, limit, stage, owner, opportunityType, region, channelType } = schema.parse(req.query);
    const skip = (page - 1) * limit;

    // proper typing (removed `any`)
    const where: Prisma.DealWhereInput = {  //const where: any
      organizationId: user.organizationId,
    };

    if (stage) {
      where.stage = stage;
    }

    if (owner) {
      where.assignedToId = owner;
    }

    if (opportunityType) {
      where.opportunityType = opportunityType;
    }

    if (region) {
      where.region = region;
    }

    if (channelType) {
      where.channelType = channelType;
    }

    const [deals, total] = await Promise.all([
      prisma.deal.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          amount: true,
          stage: true,
          currency: true,
          opportunityType: true,
          region: true,
          channelType: true,
          partnerName: true,
          createdAt: true,
          contact: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          company: {
            select: {
              id: true,
              name: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      }),
      prisma.deal.count({ where }),
    ]);

    return res.json({
      data: deals,
      pagination: { page, limit, total },
    });
  } catch (err) {
    return next(err);
  }
});


// GET SINGLE DEAL

/**
 * @openapi
 * /api/deals/get-deal/{id}:
 *   get:
 *     tags: [Deals]
 *     summary: Get single deal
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
 *         description: Deal found
 *       404:
 *         description: Deal not found
 */
dealRouter.get("/get-deal/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const deal = await prisma.deal.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        name: true,
        amount: true,
        stage: true,
        currency: true,
        closeDate: true,
        createdAt: true,
        updatedAt: true,
        contact: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
        company: {
          select: {
            id: true,
            name: true,
            industry: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        activities: {
          select: {
            id: true,
            type: true,
            message: true,
            createdAt: true,
          },
        },
        whatsappConversations: {
          select: {
            id: true,
            createdAt: true,
          },
        },
        opportunityType: true,
        region: true,
        legalEntityId: true,
        legalEntity: {
          select: {
            id: true,
            name: true,
            code: true,
            country: true,
          },
        },
        channelType: true,
        partnerId: true,
        partnerName: true,
        partnerSplitPercentage: true,
        parentSubscriptionId: true,
        parentSubscription: {
          select: {
            id: true,
            status: true,
            startDate: true,
            endDate: true,
          },
        },
        productId: true,
        product: {
          select: {
            id: true,
            name: true,
          },
        },
        sharedOwners: {
          select: {
            id: true,
            userId: true,
            role: true,
            splitPercentage: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
      },
    });

    if (!deal) {
      return next(AppError.notFound("Deal not found"));
    }

    return res.json(deal);
  } catch (err) {
    return next(err);
  }
});


// UPDATE DEAL (WITH STAGE CHANGE LOG)
/**
 * @openapi
 * /api/deals/update-deal/{id}:
 *   patch:
 *     tags: [Deals]
 *     summary: Update deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               amount:
 *                 type: number
 *               stage:
 *                 type: string
 *                 enum: [NEW, WARM, HOT, DEAD, WON, LOST]
 *               assignedToId:
 *                 type: string
 *               contactId:
 *                 type: string
 *               companyId:
 *                 type: string
 *               createClient:              
 *                 type: boolean
 *                 description: If true, creates a Client when deal is WON
 *     responses:
 *       200:
 *         description: Deal updated
 */
dealRouter.patch("/update-deal/:id",
  withActivityLog({
    entityType: "DEAL",
    type: "UPDATED",
    message: (req: any) =>
      req.body.stage
        ? `Deal moved to ${req.body.stage}`
        : "Deal updated",
  })(
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = req.user!;
        const { id } = req.params;

        if (!user.organizationId) {
          return next(AppError.badRequest("Invalid organization"));
        }

        const input = updateDealSchema.parse(req.body);

        await validateDealRelations(
          user.organizationId,
          input.contactId,
          input.companyId
        );

        // Validate Enterprise Opportunity relations & rules (BE-2 Day 5)
        await EnterpriseOpportunityService.validateEnterpriseDeal(user.organizationId, input);

        const existing = await prisma.deal.findFirst({
          where: {
            id,
            organizationId: user.organizationId,
          },
        });

        if (!existing) {
          return next(AppError.notFound("Deal not found"));
        }

        if (existing.stage === "WON" || existing.stage === "LOST") {
          return next(
            AppError.badRequest("Closed deals cannot be updated")
          );
        }

        const { sharedOwners, closeDate, ...dealData } = input;
        const updatePayload: any = { ...dealData };
        if (closeDate !== undefined) {
          updatePayload.closeDate = closeDate ? new Date(closeDate) : null;
        }

        const updated = await prisma.$transaction(async (tx) => {

          const updatedDeal = await tx.deal.update({
            where: { id },
            data: updatePayload,
          });

          // CLIENT CREATION LOGIC ADDED
          if (
            input.stage === "WON" &&
            existing.stage !== "WON" && // prevent duplicate trigger
            updatedDeal.contactId !== null
          ) {
            const contact = await tx.contact.findFirst({
              where: {
                id: updatedDeal.contactId,
                organizationId: user.organizationId!,
              },
            });

            if (
              contact &&
              !contact.clientId &&
              (input.createClient ?? false)
            ) {
              const client = await tx.client.create({
                data: {
                  name: contact.name,
                  email: contact.email,
                  phone: contact.phone,
                  organizationId: user.organizationId!,
                },
              });

              //LINK CONTACT → CLIENT
              await tx.contact.update({
                where: { id: contact.id },
                data: { clientId: client.id },
              });
            }
          }

          return updatedDeal;
        });

       // STAGE CHANGE LOGIC
        if (input.stage && input.stage !== existing.stage) {
          await prisma.dealActivity.create({
            data: {
              dealId: existing.id,
              type: "STAGE_CHANGED",
              message: `Stage changed from ${existing.stage} to ${input.stage}`,
              oldStage: existing.stage,
              newStage: input.stage,
            },
          });

          // Notify deal owner about the stage change
          if (updated.assignedToId && updated.assignedToId !== user.userId) {
            if (input.stage === "WON") {
              await notifyDealWon({
                userId: updated.assignedToId,
                organizationId: user.organizationId,
                dealId: existing.id,
                dealName: updated.name,
                actor: { id: user.userId },
              });
            } else if (input.stage === "LOST") {
              await notifyDealLost({
                userId: updated.assignedToId,
                organizationId: user.organizationId,
                dealId: existing.id,
                dealName: updated.name,
                actor: { id: user.userId },
              });
            } else {
              await notifyDealStageChanged({
                userId: updated.assignedToId,
                organizationId: user.organizationId,
                dealId: existing.id,
                dealName: updated.name,
                newStage: input.stage,
                actor: { id: user.userId },
              });
            }
          }
        }
        // trigger ONLY when moved to WON
        if (input.stage === "WON") {
          try {
            await runAutomation(AutomationTrigger.DEAL_WON, {
              dealId: existing.id,
              organizationId: user.organizationId,
            });
          } catch (e) {
            console.error("Automation failed:", e);
          }
        }

        let sharedOwnersResult;
        if (sharedOwners !== undefined) {
          sharedOwnersResult = await EnterpriseOpportunityService.syncSharedOwners(
            id,
            user.organizationId,
            sharedOwners
          );
        }

        return res.json({
          ...updated,
          ...(sharedOwnersResult ? { sharedOwners: sharedOwnersResult } : {}),
        });
      } catch (err) {
        return next(err);
      }
    })
);


// ADDED: ASSIGN DEAL

/**
 * @openapi
 * /api/deals/assign-deal/{id}:
 *   post:
 *     tags: [Deals]
 *     summary: Assign or reassign a deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - assignedToId
 *             properties:
 *               assignedToId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Deal assigned successfully
 *       404:
 *         description: Deal not found
 */
dealRouter.post(
  "/assign-deal/:id",
  withActivityLog({
    entityType: "DEAL",
    type: "ASSIGNED",
    message: (req: any) =>
      `Deal assigned to ${req.body.assignedToId}`,
    getEntityId: (req: any) => req.params.id,
  })(
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = req.user!;
        const { id } = req.params;

        const { assignedToId } = assignDealSchema.parse(req.body);

        const deal = await prisma.deal.findFirst({
          where: { id, organizationId: user.organizationId },
        });

        if (!deal) {
          return next(AppError.notFound("Deal not found"));
        }

        if (assignedToId) {
          const assignedUser = await prisma.user.findFirst({
            where: {
              id: assignedToId,
              organizationId: user.organizationId,
            },
          });

          if (!assignedUser) {
            return next(
              AppError.badRequest("Invalid assignedToId")
            );
          }
        }

       // use transaction + history
        await prisma.$transaction([
          prisma.deal.update({
            where: { id },
            data: { assignedToId },
          }),
          //assignment history
          prisma.dealAssignment.create({
            data: {
              dealId: id,
              assignedToId,
              assignedById: user.userId,
            },
          }),
          //NEW 
          prisma.dealActivity.create({
            data: {
              dealId: id,
              type: "ASSIGNED",
              message: `Deal assigned to ${assignedToId}`,
            },
          }),
        ]);

       // Notify new assignee about the deal assignment
        if (assignedToId && assignedToId !== user.userId) {
          await notifyDealAssigned({
            userId: assignedToId,
            organizationId: user.organizationId!,
            dealId: id,
            dealName: deal.name,
            actor: { id: user.userId },
          });
        }

        return res.json({ success: true });
      } catch (err) {
        return next(err);
      }
    }
  )
);


// ADDED: DEAL NOTE

/**
 * @openapi
 * /api/deals/add-note/{id}:
 *   post:
 *     tags: [Deals]
 *     summary: Add note to a deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - note
 *             properties:
 *               note:
 *                 type: string
 *     responses:
 *       201:
 *         description: Deal note created
 *       404:
 *         description: Deal not found
 */
dealRouter.post(
  "/add-note/:id",
  withActivityLog({
    entityType: "DEAL",
    type: "NOTE",
    message: (req: any) => `Note added: ${req.body.note}`,
    getEntityId: (req: any) => req.params.id,
  })(
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = req.user!;
        const { id } = req.params;

        const { note } = dealNoteSchema.parse(req.body);

        const deal = await prisma.deal.findFirst({
          where: { id, organizationId: user.organizationId },
        });

        if (!deal) {
          return next(AppError.notFound("Deal not found"));
        }

        const created = await prisma.dealNote.create({
          data: {
            dealId: id,
            createdById: user.userId,
            note,
          },
        });

        await ingestNotificationEvent({
          eventId: `deal-note-${deal.id}-${created.id}-${Date.now()}`,
          organizationId: user.organizationId,
          eventType: "DEAL.NOTE_ADDED",
          aggregateType: "DEAL",
          aggregateId: deal.id,
          idempotencyKey: `deal-note-${user.organizationId}-${deal.id}-${created.id}`,
          actor: {
            id: user.userId,
            name: (user as any)?.name || (user as any)?.email,
          },
          targetRecipients: {
            excludeUserIds: [user.userId],
          },
          payload: {
            dealId: deal.id,
            dealTitle: deal.name || "Deal",
            dealName: deal.name || "Deal",
            noteId: created.id,
            note: created.note,
            actorId: user.userId,
            actorName: (user as any)?.name || (user as any)?.email,
          },
          priority: "normal",
          deepLink: `/crm/deals/${deal.id}`,
        }).catch((err) => logger.warn({ err: err?.message }, "Failed to ingest DEAL.NOTE_ADDED notification"));

        return res.status(201).json(created);
      } catch (err) {
        return next(err);
      }
    }
  )
);

/**
 * @openapi
 * /api/deals/pipeline-stats:
 *   get:
 *     tags: [Deals]
 *     summary: Get deal pipeline stats (count and total amount per stage)
 *     description: Returns aggregated deal statistics grouped by stage.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Pipeline stats fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       stage:
 *                         type: string
 *                         enum:
 *                           - NEW
 *                           - WARM
 *                           - HOT
 *                           - DEAD
 *                           - WON
 *                           - LOST
 *                       count:
 *                         type: integer
 *                         example: 5
 *                       totalAmount:
 *                         type: number
 *                         example: 25000
 *       400:
 *         description: Invalid organization
 *       401:
 *         description: Unauthorized
 */
dealRouter.get("/pipeline-stats", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const stats = await prisma.deal.groupBy({
      by: ["stage"],
      where: {
        organizationId: user.organizationId,
      },
      _count: {
        _all: true,
      },
      _sum: {
        amount: true,
      },
    });

    //Normalize (VERY IMPORTANT for frontend kanban)
    const allStages = Object.values(DealStage);

    const formatted = allStages.map((stage) => {
      const found = stats.find((s) => s.stage === stage);

      return {
        stage,
        count: found?._count._all || 0,
        totalAmount: found?._sum.amount || 0,
      };
    });

    return res.json({ data: formatted });
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /api/deals/{id}/create-invoice:
 *   post:
 *     tags: [Deals]
 *     summary: Create invoice from a WON deal
 *     description: Creates a draft invoice using deal data. Only allowed if deal stage is WON.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Invoice created successfully
 *       400:
 *         description: Deal not WON or invoice already exists
 *       404:
 *         description: Deal not found
 */
dealRouter.post(
  "/:id/create-invoice",
  withActivityLog({
    entityType: "DEAL",
    type: "INVOICE_CREATED",
    message: () => `Invoice created from deal`,
    getEntityId: (req: any) => req.params.id,
  })(
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = req.user!;
        const { id } = req.params;

        if (!user.organizationId) {
          return next(AppError.badRequest("Invalid organization"));
        }

        // Get deal
        const deal = await prisma.deal.findFirst({
          where: {
            id,
            organizationId: user.organizationId,
          },
          include: {
            contact: true,
            company: true,
          },
        });

        if (!deal) {
          return next(AppError.notFound("Deal not found"));
        }

        //Validate WON stage
        if (deal.stage !== "WON") {
          return next(
            AppError.badRequest("Invoice can only be created for WON deals")
          );
        }

        // Prevent duplicate invoice (IMPORTANT FIX)
        const existingInvoice = await prisma.invoice.findFirst({
          where: {
            dealId: deal.id,
            organizationId: user.organizationId,
          },
        });

        if (existingInvoice) {
          return next(
            AppError.badRequest("Invoice already exists for this deal")
          );
        }

        // Prepare client name (SAFE FALLBACK)
        const clientName =
          deal.contact?.name ??
          deal.company?.name ??
          deal.name ??
          "Unknown Client";

        // Create invoice
        const invoice = await prisma.invoice.create({
          data: {
            organizationId: user.organizationId,
            clientName,
            dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            status: "DRAFT",

            //relation
            dealId: deal.id,

            items: {
              create: [
                {
                  description: deal.name,
                  quantity: 1,
                  price: deal.amount,
                },
              ],
            },
          },
          include: {
            items: true,
          },
        });

        return res.status(201).json(invoice);
      } catch (err) {
        return next(err);
      }
    }
  )
);


/**
 * @openapi
 * /api/deals/export:
 *   get:
 *     tags:
 *       - Deals
 *     summary: Export deals as CSV
 *     description: |
 *       Downloads deals for the authenticated user's organization as a CSV file.
 *       Supports optional filtering by stage and assigned user.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: stage
 *         schema:
 *           type: string
 *           enum: [NEW, WARM, HOT, DEAD, WON, LOST]
 *         description: Filter deals by stage
 *       - in: query
 *         name: assignedToId
 *         schema:
 *           type: string
 *         description: Filter deals by assigned user ID
 *     responses:
 *       200:
 *         description: CSV file containing deals data
 *         headers:
 *           Content-Type:
 *             schema:
 *               type: string
 *               example: text/csv
 *           Content-Disposition:
 *             schema:
 *               type: string
 *               example: attachment; filename="deals-2026-06-17.csv"
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
 *       400:
 *         description: Invalid organization
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
dealRouter.get("/export", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const { stage, assignedToId } = req.query;

    //properly define where
    const where: Prisma.DealWhereInput = {
      organizationId: user.organizationId,
    };

    //stage filter
    if (stage && Object.values(DealStage).includes(stage as DealStage)) {
      where.stage = stage as DealStage;
    }

    //assigned user filter
    if (assignedToId && typeof assignedToId === "string") {
      where.assignedToId = assignedToId;
    }

    const deals = await prisma.deal.findMany({
      where,
      include: {
        contact: true,
        company: true,
        assignedTo: true,
      },
    });

    const formatted = deals.map((d) => ({
      id: d.id,
      name: d.name,
      amount: d.amount,
      stage: d.stage,
      contact: d.contact?.name || "N/A",
      company: d.company?.name || "N/A",
      assignedTo: d.assignedTo?.name || "N/A",
      createdAt: d.createdAt.toISOString(),
    }));

    if (formatted.length === 0) {
      const emptyCSV = `id,name,amount,stage,contact,company,assignedTo,createdAt\n`;

      res.header("Content-Type", "text/csv");
      res.attachment(`deals-${new Date().toISOString()}.csv`);

      return res.send(emptyCSV);
    }

    const { generateCSV } = await import("../utils/csv");
    const csv = generateCSV(formatted);

    res.header("Content-Type", "text/csv");

    //dynamic filename 
    res.attachment(`deals-${new Date().toISOString()}.csv`);

    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/deals/bulk-assign:
 *   patch:
 *     tags: [Deals]
 *     summary: Bulk assign deals
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *               - assignedToId
 *             properties:
 *               ids:
 *                 type: array
 *                 items:
 *                   type: string
 *               assignedToId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Deals assigned successfully
 */
dealRouter.patch(
  "/bulk-assign",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization"
          )
        );
      }

      const {
        ids,
        assignedToId,
      } = bulkAssignSchema.parse(
        req.body
      );

      const result =
        await prisma.$transaction(
          async (tx) => {
            await tx.deal.updateMany({
              where: {
                id: {
                  in: ids,
                },
                organizationId:
                  user.organizationId,
              },
              data: {
                assignedToId,
              },
            });

            await tx.dealAssignment.createMany({
              data: ids.map(
                (dealId) => ({
                  dealId,
                  assignedToId,
                  assignedById:
                    user.userId,
                })
              ),
            });

            return {
              success: true,
              affectedRows:
                ids.length,
            };
          }
        );

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/bulk-update:
 *   patch:
 *     tags: [Deals]
 *     summary: Bulk update deals
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *               - data
 *             properties:
 *               ids:
 *                 type: array
 *                 items:
 *                   type: string
 *               data:
 *                 type: object
 *                 properties:
 *                   stage:
 *                     type: string
 *                     enum:
 *                       - NEW
 *                       - WARM
 *                       - HOT
 *                       - DEAD
 *                       - WON
 *                       - LOST
 *                   assignedToId:
 *                     type: string
 *                     nullable: true
 *                   contactId:
 *                     type: string
 *                     nullable: true
 *                   companyId:
 *                     type: string
 *                     nullable: true
 *     responses:
 *       200:
 *         description: Deals updated successfully
 */
dealRouter.patch(
  "/bulk-update",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization"
          )
        );
      }

      const {
        ids,
        data,
      } =
        bulkDealUpdateSchema.parse(
          req.body
        );

      await validateDealRelations(
        user.organizationId,
        data.contactId,
        data.companyId
      );

      const result =
        await prisma.deal.updateMany({
          where: {
            id: {
              in: ids,
            },
            organizationId:
              user.organizationId,
          },
          data,
        });

      return res.json({
        success: true,
        affectedRows:
          result.count,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/bulk-delete:
 *   delete:
 *     tags: [Deals]
 *     summary: Bulk delete deals
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *             properties:
 *               ids:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Deals deleted successfully
 */
dealRouter.delete(
  "/bulk-delete",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization"
          )
        );
      }

      const { ids } =
        bulkDeleteSchema.parse(
          req.body
        );

      const result =
        await prisma.deal.deleteMany({
          where: {
            id: {
              in: ids,
            },
            organizationId:
              user.organizationId,
          },
        });

      return res.json({
        success: true,
        affectedRows:
          result.count,
      });
    } catch (err) {
      return next(err);
    }
  }
);