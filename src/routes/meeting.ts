import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const meetingRouter = Router();

const createMeetingSchema = z.object({
  title: z.string().min(1),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  attendees: z.array(z.string()).optional().default([]),
  location: z.string().optional().nullable(),
  meetingLink: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  dealId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
});

const updateMeetingSchema = createMeetingSchema.partial();

/**
 * @openapi
 * /api/meetings/create:
 *   post:
 *     tags: [Meetings]
 *     summary: Create a meeting
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       201:
 *         description: Meeting created
 */
meetingRouter.post("/create", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = createMeetingSchema.parse(req.body);

    const meeting = await prisma.meeting.create({
      data: {
        title: input.title,
        startTime: input.startTime,
        endTime: input.endTime,
        attendees: input.attendees,
        location: input.location,
        meetingLink: input.meetingLink,
        leadId: input.leadId,
        dealId: input.dealId,
        contactId: input.contactId,
        organizationId: user.organizationId!,
      },
    });

    const entityType = input.contactId
      ? "CONTACT"
      : input.leadId
      ? "LEAD"
      : input.dealId
      ? "DEAL"
      : null;

    const entityId =
      input.contactId || input.leadId || input.dealId;

    if (entityType && entityId) {
      await prisma.activity.create({
        data: {
          organizationId: user.organizationId,
          entityType,
          entityId,
          type: "MEETING_SCHEDULED",
          message: `Meeting scheduled: ${input.title}`,
          metadata: {
            meetingId: meeting.id,
            title: input.title,
            startTime: input.startTime,
            endTime: input.endTime,
            attendees: input.attendees,
            location: input.location,
            meetingLink: input.meetingLink,
          },
          createdById: user.userId,
        },
      });
    }

    return res.status(201).json(meeting);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/meetings/get-meetings:
 *   get:
 *     tags: [Meetings]
 *     summary: Get meetings
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Meetings list
 */
meetingRouter.get("/get-meetings", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
         return next(AppError.badRequest("Organization ID missing"));
    }

    const querySchema = z.object({
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      attendee: z.string().optional(),
    });

    const { startDate, endDate, attendee } = querySchema.parse(req.query);

    const where: any = {
      organizationId: user.organizationId!,
    };

    if (startDate || endDate) {
      where.startTime = {};

      if (startDate) where.startTime.gte = new Date(startDate);
      if (endDate) where.startTime.lte = new Date(endDate);
    }

    if (attendee) {
      where.attendees = {
        array_contains: attendee,
      };
    }

    const meetings = await prisma.meeting.findMany({
      where,
      include: {
        lead: true,
        deal: true,
        contact: true,
      },
      orderBy: {
        startTime: "asc",
      },
    });

    return res.status(200).json(meetings);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/meetings/update-meeting/{id}:
 *   patch:
 *     tags: [Meetings]
 *     summary: Update meeting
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
 *         description: Meeting updated
 */
meetingRouter.patch("/update-meeting/:id", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;

    const input = updateMeetingSchema.parse(req.body);

    const existing = await prisma.meeting.findFirst({
      where: {
        id,
        organizationId: user.organizationId!,
      },
    });

    if (!existing) {
      return next(AppError.notFound("Meeting not found"));
    }

    const meeting = await prisma.meeting.update({
      where: { id },
      data: input,
    });

    return res.status(200).json(meeting);
  } catch (err) {
    return next(err);
  }
});

export default meetingRouter;