import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { generateJoinLink } from "../services/meetingProviderLink.service";
import { logger } from "../shared/logger";
import { DomainEventService } from "../services/domainEvent.service";

export const meetingRouter = Router();

const PROVIDER_MAP: Record<string, "GOOGLE_MEET" | "ZOOM" | "TEAMS"> = {
  google_meet: "GOOGLE_MEET",
  zoom: "ZOOM",
  teams: "TEAMS",
};

const createMeetingSchema = z.object({
  title: z.string().min(1),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  attendees: z.array(z.string()).optional().default([]),
  location: z.string().optional().nullable(),
  meetingLink: z.string().optional().nullable(),
  provider: z.enum(["google_meet", "zoom", "teams"]).optional(),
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
 *     summary: Create a meeting, optionally generating a real provider join link
 *     description: |
 *       If `provider` is set to `google_meet`, a real Google Meet link is generated via
 *       the Google Calendar API using the creator's connected Gmail/Google account
 *       (see POST /email/oauth/gmail/connect). If `zoom` or `teams`, a placeholder
 *       join link is generated pending real Zoom/Teams OAuth integration.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title, startTime, endTime]
 *             properties:
 *               title:
 *                 type: string
 *               startTime:
 *                 type: string
 *                 format: date-time
 *               endTime:
 *                 type: string
 *                 format: date-time
 *               attendees:
 *                 type: array
 *                 items:
 *                   type: string
 *               location:
 *                 type: string
 *                 nullable: true
 *               meetingLink:
 *                 type: string
 *                 nullable: true
 *                 description: Manual link, used if provider is omitted
 *               provider:
 *                 type: string
 *                 enum: [google_meet, zoom, teams]
 *                 description: If set, a join link is auto-generated for this provider
 *               leadId:
 *                 type: string
 *                 nullable: true
 *               dealId:
 *                 type: string
 *                 nullable: true
 *               contactId:
 *                 type: string
 *                 nullable: true
 *     responses:
 *       201:
 *         description: Meeting created. `providerLinkError` is present (non-null) if link generation failed but the meeting was still created.
 */
meetingRouter.post("/create", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = createMeetingSchema.parse(req.body);

    let joinUrl: string | null = null;
    let providerLinkError: string | null = null;

    if (input.provider) {
      try {
        joinUrl = await generateJoinLink(
          PROVIDER_MAP[input.provider],
          user.userId,
          input.title,
          input.startTime,
          input.endTime,
          input.attendees
        );
      } catch (err: any) {
        // Don't block meeting creation if link generation fails (e.g. no
        // connected Google account for GOOGLE_MEET) — surface it in the
        // response instead so the caller can retry or add a link manually.
        providerLinkError = err?.message ?? "Failed to generate provider join link";
      }
    }

    const meeting = await prisma.meeting.create({
      data: {
        title: input.title,
        startTime: input.startTime,
        endTime: input.endTime,
        attendees: input.attendees,
        location: input.location,
        meetingLink: input.meetingLink ?? joinUrl,
        provider: input.provider ? PROVIDER_MAP[input.provider] : null,
        joinUrl,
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

    try {
      await DomainEventService.publish({
        eventType: "meeting.scheduled",
        entityType: "MEETING",
        organizationId: user.organizationId,
        entityId: meeting.id,
        actorId: user.userId,
        title: meeting.title,
        startTime: meeting.startTime.toISOString(),
        endTime: meeting.endTime.toISOString(),
        location: meeting.location,
        meetingLink: meeting.meetingLink,
        provider: meeting.provider,
        leadId: meeting.leadId,
        dealId: meeting.dealId,
        contactId: meeting.contactId,
        isRecurring: meeting.isRecurring,
        recurrenceRule: meeting.recurrenceRule,
      });
    } catch (eventErr) {
      logger.error(
        { err: eventErr, meetingId: meeting.id, organizationId: user.organizationId },
        "Failed to publish meeting.scheduled domain event"
      );
    }

   return res.status(201).json({ ...meeting, providerLinkError });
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
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *       - in: query
 *         name: attendee
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Meetings list
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   title:
 *                     type: string
 *                   provider:
 *                     type: string
 *                     nullable: true
 *                     enum: [GOOGLE_MEET, ZOOM, TEAMS]
 *                   joinUrl:
 *                     type: string
 *                     nullable: true
 *                   recordingUrl:
 *                     type: string
 *                     nullable: true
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

    const timeChanged =
      meeting.startTime.getTime() !== existing.startTime.getTime() ||
      meeting.endTime.getTime() !== existing.endTime.getTime();

    if (timeChanged) {
      try {
        await DomainEventService.publish({
          eventType: "meeting.rescheduled",
          entityType: "MEETING",
          organizationId: user.organizationId,
          entityId: meeting.id,
          actorId: user.userId,
          title: meeting.title,
          startTime: meeting.startTime.toISOString(),
          endTime: meeting.endTime.toISOString(),
          previousStartTime: existing.startTime.toISOString(),
          previousEndTime: existing.endTime.toISOString(),
          location: meeting.location,
          meetingLink: meeting.meetingLink,
          provider: meeting.provider,
          leadId: meeting.leadId,
          dealId: meeting.dealId,
          contactId: meeting.contactId,
          isRecurring: meeting.isRecurring,
          recurrenceRule: meeting.recurrenceRule,
        });
      } catch (eventErr) {
        logger.error(
          { err: eventErr, meetingId: meeting.id, organizationId: user.organizationId },
          "Failed to publish meeting.rescheduled domain event"
        );
      }
    }

    return res.status(200).json(meeting);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/meetings/{id}:
 *   delete:
 *     tags: [Meetings]
 *     summary: Delete a meeting
 *     description: Deletes a meeting by ID using the shorthand route.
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
 *         description: Meeting deleted
 *       404:
 *         description: Meeting not found
 */
meetingRouter.delete("/:id", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const meeting = await prisma.meeting.findFirst({
      where: { id: req.params.id, organizationId: user.organizationId },
      select: {
        id: true,
        organizationId: true,
        title: true,
        startTime: true,
        endTime: true,
        location: true,
        meetingLink: true,
        provider: true,
        leadId: true,
        dealId: true,
        contactId: true,
        isRecurring: true,
        recurrenceRule: true,
      },
    });

    if (!meeting) {
      return next(AppError.notFound("Meeting not found"));
    }

    await prisma.meeting.delete({ where: { id: meeting.id } });

    try {
      await DomainEventService.publish({
        eventType: "meeting.cancelled",
        entityType: "MEETING",
        organizationId: meeting.organizationId,
        entityId: meeting.id,
        actorId: user.userId,
        title: meeting.title,
        startTime: meeting.startTime.toISOString(),
        endTime: meeting.endTime.toISOString(),
        location: meeting.location,
        meetingLink: meeting.meetingLink,
        provider: meeting.provider,
        leadId: meeting.leadId,
        dealId: meeting.dealId,
        contactId: meeting.contactId,
        isRecurring: meeting.isRecurring,
        recurrenceRule: meeting.recurrenceRule,
      });
    } catch (eventErr) {
      logger.error(
        { err: eventErr, meetingId: meeting.id, organizationId: meeting.organizationId },
        "Failed to publish meeting.cancelled domain event"
      );
    }

    return res.json({ success: true, message: "Meeting deleted successfully" });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/meetings/delete-meeting/{id}:
 *   delete:
 *     tags: [Meetings]
 *     summary: Delete a calendar meeting
 *     description: Deletes a meeting shown in the calendar. Related meeting reminders and attendees are removed by database cascades.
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
 *         description: Meeting deleted
 *       404:
 *         description: Meeting not found
 */
meetingRouter.delete("/delete-meeting/:id", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const meeting = await prisma.meeting.findFirst({
      where: { id: req.params.id, organizationId: user.organizationId },
      select: {
        id: true,
        organizationId: true,
        title: true,
        startTime: true,
        endTime: true,
        location: true,
        meetingLink: true,
        provider: true,
        leadId: true,
        dealId: true,
        contactId: true,
        isRecurring: true,
        recurrenceRule: true,
      },
    });

    if (!meeting) {
      return next(AppError.notFound("Meeting not found"));
    }

    await prisma.meeting.delete({ where: { id: meeting.id } });

    try {
      await DomainEventService.publish({
        eventType: "meeting.cancelled",
        entityType: "MEETING",
        organizationId: meeting.organizationId,
        entityId: meeting.id,
        actorId: user.userId,
        title: meeting.title,
        startTime: meeting.startTime.toISOString(),
        endTime: meeting.endTime.toISOString(),
        location: meeting.location,
        meetingLink: meeting.meetingLink,
        provider: meeting.provider,
        leadId: meeting.leadId,
        dealId: meeting.dealId,
        contactId: meeting.contactId,
        isRecurring: meeting.isRecurring,
        recurrenceRule: meeting.recurrenceRule,
      });
    } catch (eventErr) {
      logger.error(
        { err: eventErr, meetingId: meeting.id, organizationId: meeting.organizationId },
        "Failed to publish meeting.cancelled domain event"
      );
    }

    return res.json({ success: true, message: "Meeting deleted successfully" });
  } catch (err) {
    return next(err);
  }
});

// ─── REMINDERS ────────────────────────────────────────

/**
 * @openapi
 * /api/meetings/{id}/reminders:
 *   post:
 *     tags: [Meetings]
 *     summary: Add a reminder to a meeting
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
 *             properties:
 *               minutesBefore:
 *                 type: number
 *               reminderType:
 *                 type: string
 *                 enum: [EMAIL, SMS, PUSH]
 *     responses:
 *       201:
 *         description: Reminder created
 */
meetingRouter.post("/:id/reminders", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const schema = z.object({
      minutesBefore: z.number().int().positive(),
      reminderType: z.enum(["EMAIL", "SMS", "PUSH"]),
    });

    const input = schema.parse(req.body);

    const meeting = await prisma.meeting.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!meeting) return next(AppError.notFound("Meeting not found"));

    const reminder = await prisma.meetingReminder.create({
      data: {
        meetingId: id,
        minutesBefore: input.minutesBefore,
        reminderType: input.reminderType,
      },
    });

    return res.status(201).json(reminder);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/meetings/{id}/reminders:
 *   get:
 *     tags: [Meetings]
 *     summary: Get reminders for a meeting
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
 *         description: List of reminders
 */
meetingRouter.get("/:id/reminders", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const meeting = await prisma.meeting.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!meeting) return next(AppError.notFound("Meeting not found"));

    const reminders = await prisma.meetingReminder.findMany({
      where: { meetingId: id },
      orderBy: { minutesBefore: "asc" },
    });

    return res.status(200).json(reminders);
  } catch (err) {
    return next(err);
  }
});

// ─── ATTENDEES ────────────────────────────────────────

/**
 * @openapi
 * /api/meetings/{id}/attendees:
 *   post:
 *     tags: [Meetings]
 *     summary: Add a structured attendee to a meeting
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
 *             properties:
 *               email:
 *                 type: string
 *               name:
 *                 type: string
 *     responses:
 *       201:
 *         description: Attendee added
 */
meetingRouter.post("/:id/attendees", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const schema = z.object({
      email: z.string().email(),
      name: z.string().optional(),
    });

    const input = schema.parse(req.body);

    const meeting = await prisma.meeting.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!meeting) return next(AppError.notFound("Meeting not found"));

    const attendee = await prisma.meetingAttendee.create({
      data: {
        meetingId: id,
        email: input.email,
        name: input.name,
      },
    });

    return res.status(201).json(attendee);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/meetings/{id}/attendees/{attendeeId}:
 *   patch:
 *     tags: [Meetings]
 *     summary: Update attendee RSVP status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: attendeeId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Attendee updated
 */
meetingRouter.patch("/:id/attendees/:attendeeId", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id, attendeeId } = req.params;

    const schema = z.object({
      rsvpStatus: z.enum(["PENDING", "ACCEPTED", "DECLINED"]),
    });

    const input = schema.parse(req.body);

    const meeting = await prisma.meeting.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!meeting) return next(AppError.notFound("Meeting not found"));

    const attendee = await prisma.meetingAttendee.update({
      where: { id: attendeeId },
      data: { rsvpStatus: input.rsvpStatus },
    });

    return res.status(200).json(attendee);
  } catch (err) {
    return next(err);
  }
});

// ─── RECURRING OCCURRENCES ────────────────────────────

/**
 * @openapi
 * /api/meetings/{id}/occurrences:
 *   post:
 *     tags: [Meetings]
 *     summary: Generate recurring meeting occurrences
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
 *         description: Occurrences created
 */
meetingRouter.post("/:id/occurrences", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const meeting = await prisma.meeting.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!meeting) return next(AppError.notFound("Meeting not found"));
    if (!meeting.isRecurring || !meeting.recurrenceRule) {
      return next(AppError.badRequest("Meeting is not set as recurring"));
    }

    const occurrences = [];
    let current = new Date(meeting.startTime);
    const end = meeting.recurrenceEnd
      ? new Date(meeting.recurrenceEnd)
      : new Date(Date.now() + 90 * 24 * 60 * 60 * 1000); // 90 days default

    const duration =
      new Date(meeting.endTime).getTime() -
      new Date(meeting.startTime).getTime();

    while (current <= end) {
      // skip the original
      if (current.getTime() !== new Date(meeting.startTime).getTime()) {
        occurrences.push({
          title: meeting.title,
          startTime: new Date(current),
          endTime: new Date(current.getTime() + duration),
          location: meeting.location,
          meetingLink: meeting.meetingLink,
          attendees: meeting.attendees ?? undefined,
          leadId: meeting.leadId,
          dealId: meeting.dealId,
          contactId: meeting.contactId,
          organizationId: meeting.organizationId,
          isRecurring: false,
        });
      }

      if (meeting.recurrenceRule === "daily") {
        current.setDate(current.getDate() + 1);
      } else if (meeting.recurrenceRule === "weekly") {
        current.setDate(current.getDate() + 7);
      } else if (meeting.recurrenceRule === "monthly") {
        current.setMonth(current.getMonth() + 1);
      } else {
        break;
      }
    }

    const created = await prisma.meeting.createMany({ data: occurrences });

    return res.status(201).json({
      message: `${created.count} occurrences created`,
      count: created.count,
    });
  } catch (err) {
    return next(err);
  }
});

// ─── CALENDAR SYNC ────────────────────────────────────

/**
 * @openapi
 * /api/meetings/{id}/sync-calendar:
 *   post:
 *     tags: [Meetings]
 *     summary: Sync meeting to external calendar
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
 *             properties:
 *               externalCalendarId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Calendar sync status updated
 */
meetingRouter.post("/:id/sync-calendar", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const schema = z.object({
      externalCalendarId: z.string().min(1),
    });

    const input = schema.parse(req.body);

    const meeting = await prisma.meeting.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!meeting) return next(AppError.notFound("Meeting not found"));

    const updated = await prisma.meeting.update({
      where: { id },
      data: {
        externalCalendarId: input.externalCalendarId,
        calendarSyncStatus: "SYNCED",
      },
    });

    return res.status(200).json({
      message: "Calendar sync status updated",
      meeting: updated,
    });
  } catch (err) {
    return next(err);
  }
});

// ─── AI SUMMARY ───────────────────────────────────────

/**
 * @openapi
 * /api/meetings/{id}/summarize:
 *   post:
 *     tags: [Meetings]
 *     summary: Generate AI summary from meeting transcript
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
 *             properties:
 *               transcript:
 *                 type: string
 *     responses:
 *       200:
 *         description: AI summary generated
 */
meetingRouter.post("/:id/summarize", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const schema = z.object({
      transcript: z.string().min(10),
    });

    const input = schema.parse(req.body);

    const meeting = await prisma.meeting.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!meeting) return next(AppError.notFound("Meeting not found"));

    const { getActiveProvider } = await import("../services/aiProviderService");
    const ai = getActiveProvider();

    const aiSummary = await ai.chat(
      [{ role: "user", content: `Please summarize this meeting transcript:\n\n${input.transcript}` }],
      `You are a business assistant. Summarize meeting transcripts into clear, concise bullet points covering: key decisions made, action items, and next steps.`
    );

    const updated = await prisma.meeting.update({
      where: { id },
      data: {
        transcript: input.transcript,
        aiSummary,
      },
    });

    return res.status(200).json({
      aiSummary,
      meeting: updated,
    });
  } catch (err) {
    return next(err);
  }
});




export default meetingRouter;
