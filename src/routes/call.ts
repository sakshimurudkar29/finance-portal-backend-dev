import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { CallOutcome } from "@prisma/client";
import { withActivityLog } from "../middleware/activityMiddleware";

export const callRouter = Router();

const createCallSchema = z.object({
  contactId: z.string().min(1),
  duration: z.coerce.number().min(0),
  outcome: z.nativeEnum(CallOutcome),
  notes: z.string().optional().nullable(),
});

const getCallsSchema = z.object({
  contactId: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().default(1),
  limit: z.coerce.number().default(10),
});

/**
 * @openapi
 * /api/calls/log:
 *   post:
 *     tags: [Calls]
 *     summary: Log a call against a contact
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - contactId
 *               - duration
 *               - outcome
 *             properties:
 *               contactId:
 *                 type: string
 *               duration:
 *                 type: number
 *               outcome:
 *                 type: string
 *                 enum: [CONNECTED, NO_ANSWER, VOICEMAIL]
 *               notes:
 *                 type: string
 *     responses:
 *       201:
 *         description: Call logged successfully
 */
callRouter.post('/log', withActivityLog({
  entityType: "CONTACT",
  type: "CALL_LOGGED",
  message: (req: Request, data: any) => `Call logged (${data.outcome}, ${data.duration}s)`,
  getEntityId: (req: Request, data: any) => data.contactId,
})(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest('Organization ID missing'));
    }

    const input = createCallSchema.parse(req.body);

    const contact = await prisma.contact.findFirst({
      where: {
        id: input.contactId,
        organizationId: user.organizationId,
      },
    });

    if (!contact) {
      return next(AppError.notFound('Contact not found'));
    }

    const call = await prisma.call.create({
      data: {
        organizationId: user.organizationId,
        contactId: input.contactId,
        duration: input.duration,
        outcome: input.outcome,
        notes: input.notes,
      },
      include: {
        contact: true,
      },
    });

    
    //  ADDED: ACTIVITY LOGGING
    await prisma.activity.create({
      data: {
        organizationId: user.organizationId,
        entityType: "CONTACT", // calls are tied to contact
        entityId: input.contactId,
        type: "CALL_LOGGED",
        message: `Call ${input.outcome} (${input.duration}s)`,
        metadata: {
          duration: input.duration,
          outcome: input.outcome,
          notes: input.notes,
        },
        createdById: user.userId, // ⚠️ check this matches your auth payload
      },
    });

    return res.status(201).json(call);
  } catch (err) {
    console.error("ERROR -----> ",err);
    return next(err);
  }
}));

/**
 * @openapi
 * /api/calls/get-calls:
 *   get:
 *     tags: [Calls]
 *     summary: Get call logs
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: contactId
 *         schema:
 *           type: string
 *       - in: query
 *         name: from
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: to
 *         schema:
 *           type: string
 *           format: date
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: List of call logs
 */
callRouter.get('/get-calls', async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest('Organization ID missing'));
    }

    const { contactId, from, to, page, limit } = getCallsSchema.parse(req.query);

    const where: any = {
      organizationId: user.organizationId,
    };

    if (contactId) {
      where.contactId = contactId;
    }

    if (from || to) {
      where.createdAt = {};

      if (from) {
        where.createdAt.gte = new Date(from);
      }

      if (to) {
        where.createdAt.lte = new Date(to);
      }
    }

    const skip = (page - 1) * limit;

    const [calls, total] = await Promise.all([
      prisma.call.findMany({
        where,
        include: {
          contact: true,
        },
        orderBy: {
          createdAt: 'desc',
        },
        skip,
        take: limit,
      }),
      prisma.call.count({ where }),
    ]);

    return res.status(200).json({
      data: calls,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    return next(err);
  }
});