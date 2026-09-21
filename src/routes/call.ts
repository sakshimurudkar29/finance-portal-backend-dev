import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { CallOutcome } from "@prisma/client";
import { withActivityLog } from "../middleware/activityMiddleware";
import { transcribeCall } from "../services/callTranscriptionService";
import { CommunicationNotificationAdapter } from "../services/notification/adapters/communicationNotification.adapter";
import { logger } from "../shared/logger";


export const callRouter = Router();

const createCallSchema = z.object({
  contactId: z.string().min(1),
  duration: z.coerce.number().min(0),
  outcome: z.nativeEnum(CallOutcome),
  notes: z.string().optional().nullable(),
  recordingUrl: z.string().url().optional(),
  recordingDuration: z.coerce.number().optional(),
  recordingFormat: z.string().optional(),
  recordingSizeBytes: z.coerce.number().optional(),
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
        recordingUrl: input.recordingUrl,
        recordingDuration: input.recordingDuration,
        recordingFormat: input.recordingFormat,
        recordingSizeBytes: input.recordingSizeBytes,
        createdById: user.userId,
        transcriptionStatus: input.recordingUrl ? "PENDING" : null,
      },
      include: {
        contact: true,
        createdBy: { select: { id: true, name: true, email: true } },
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

    // Invoke communication notification adapter for missed calls
    if (call.outcome !== CallOutcome.CONNECTED) {
      try {
        await CommunicationNotificationAdapter.notifyCallMissed({
          organizationId: user.organizationId,
          callId: call.id,
          contactId: call.contactId,
          callerName: contact?.name || undefined,
          callerPhone: contact?.phone || undefined,
          duration: call.duration,
          actorId: user.userId,
        });
      } catch (notifErr: any) {
        logger.error({ err: notifErr?.message, callId: call.id }, "Failed to dispatch missed call notification");
      }
    }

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
          createdBy: { select: { id: true, name: true, email: true } },
          callNotes: {
            orderBy: { createdAt: 'desc' },
            include: {
              createdBy: { select: { id: true, name: true, email: true } },
            },
          },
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

const addCallNoteSchema = z.object({
  note: z.string().min(1),
});

/**
 * @openapi
 * /api/calls/{id}/notes:
 *   post:
 *     tags: [Calls]
 *     summary: Add a timeline note to a call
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
 *         description: Note added successfully
 *       404:
 *         description: Call not found
 */
callRouter.post('/:id/notes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest('Organization ID missing'));
    }

    const paramsSchema = z.object({ id: z.string().min(1) });
    const { id } = paramsSchema.parse(req.params);
    const { note } = addCallNoteSchema.parse(req.body);

    const call = await prisma.call.findFirst({
      where: { id, organizationId: user.organizationId },
    });

    if (!call) {
      return next(AppError.notFound('Call not found'));
    }

    const callNote = await prisma.callNote.create({
      data: {
        callId: id,
        createdById: user.userId,
        note,
      },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });

    return res.status(201).json(callNote);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /api/calls/{id}/transcribe:
 *   post:
 *     tags: [Calls]
 *     summary: Trigger AI transcription for a call recording
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       202:
 *         description: Transcription started
 *       400:
 *         description: Call has no recording to transcribe
 *       404:
 *         description: Call not found
 */
callRouter.post('/:id/transcribe', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest('Organization ID missing'));
    }

    const paramsSchema = z.object({ id: z.string().min(1) });
    const { id } = paramsSchema.parse(req.params);

    const call = await prisma.call.findFirst({
      where: { id, organizationId: user.organizationId },
    });

    if (!call) {
      return next(AppError.notFound('Call not found'));
    }

    if (!call.recordingUrl) {
      return next(AppError.badRequest('This call has no recording to transcribe'));
    }

    // Fire and forget — don't block the response on transcription completing
    transcribeCall(id).catch((err) => {
      console.error(`Transcription failed for call ${id}:`, err);
    });

    return res.status(202).json({
      success: true,
      message: 'Transcription started',
      callId: id,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/calls/{id}/transcription-status:
 *   get:
 *     tags: [Calls]
 *     summary: Get the current transcription status/result for a call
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
 *         description: Transcription status and text (if completed)
 *       404:
 *         description: Call not found
 */
callRouter.get('/:id/transcription-status', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest('Organization ID missing'));
    }

    const paramsSchema = z.object({ id: z.string().min(1) });
    const { id } = paramsSchema.parse(req.params);

    const call = await prisma.call.findFirst({
      where: { id, organizationId: user.organizationId },
      select: {
        id: true,
        transcriptionStatus: true,
        transcriptText: true,
        transcriptionError: true,
      },
    });

    if (!call) {
      return next(AppError.notFound('Call not found'));
    }

    return res.status(200).json(call);
  } catch (err) {
    return next(err);
  }
});