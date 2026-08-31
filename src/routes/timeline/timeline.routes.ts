import { Router, Request, Response, NextFunction } from "express";
import { TimelineService } from "../../services/timeline/timeline.service";
import { CreateTimelineEventSchema } from "../../validators/timeline.validator";
import { requireAuth, requireOrganization } from "../../middleware/auth";
import { AppError, ErrorCode } from "../../shared/error";

import { getEventTypes } from "./eventTypes.routes";
const router = Router();
router.get("/customer-timeline/event-types", requireAuth, getEventTypes);
const service = new TimelineService();

/**
 * @openapi
 * /customers/{id}/timeline/events:
 *   post:
 *     tags: [Customer Timeline]
 *     summary: Create a customer timeline event
 *     description: Creates a timeline event for a customer in the authenticated user's organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Customer ID
 *         schema:
 *           type: string
 *           example: cm123456789012345678901234
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [eventType, source]
 *             properties:
 *               eventType:
 *                 type: string
 *                 example: status_changed
 *               source:
 *                 type: string
 *                 description: Use INTERNAL for events without external provenance.
 *                 example: INTERNAL
 *               channel:
 *                 type: string
 *                 nullable: true
 *                 example: EMAIL
 *               confidence:
 *                 type: number
 *                 format: float
 *                 minimum: 0
 *                 maximum: 1
 *                 example: 0.95
 *               payloadVersion:
 *                 type: string
 *                 default: "1.0"
 *                 example: "1.0"
 *               metadata:
 *                 description: Additional event metadata.
 *                 nullable: true
 *                 example: { "previousStatus": "NEW", "currentStatus": "QUALIFIED" }
 *               externalId:
 *                 type: string
 *                 nullable: true
 *                 example: external-event-123
 *               provenance:
 *                 type: object
 *                 additionalProperties: true
 *                 description: Required when source is not INTERNAL.
 *                 example: { "provider": "hubspot", "recordId": "hs-123" }
 *               relatedEntityIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 default: []
 *               actorId:
 *                 type: string
 *                 nullable: true
 *               actorName:
 *                 type: string
 *                 nullable: true
 *               timestamp:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-08-26T10:30:00.000Z"
 *     responses:
 *       201:
 *         description: Timeline event created successfully.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/CustomerTimelineEvent'
 *       400:
 *         description: Invalid event data or missing provenance for an external event.
 *       401:
 *         description: Authentication required.
 *       404:
 *         description: Customer not found in the authenticated organization.
 */
router.post(
  "/customers/:id/timeline/events",
  requireAuth,
  requireOrganization,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const data = CreateTimelineEventSchema.parse({ ...req.body, customerId: id });
      
      // Additional validation: Ensure customer belongs to tenant
      const { prisma } = await import("../../lib/prisma");
      const customer = await prisma.client.findFirst({
        where: { id, organizationId: req.user!.organizationId! }
      });

      if (!customer) {
        return next(new AppError(ErrorCode.NOT_FOUND, "Customer not found.", 404));
      }

      const event = await service.createEvent(req.user!.organizationId!, data);
      res.status(201).json(event);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /customers/{id}/timeline:
 *   get:
 *     tags: [Customer Timeline]
 *     summary: List customer timeline events
 *     description: Returns cursor-paginated timeline events for a customer in the authenticated user's organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Customer ID
 *         schema:
 *           type: string
 *           example: cm123456789012345678901234
 *       - in: query
 *         name: cursor
 *         description: Event ID returned as nextCursor by the previous response.
 *         schema:
 *           type: string
 *       - in: query
 *         name: types
 *         description: Comma-separated event types to include.
 *         schema:
 *           type: string
 *           example: status_changed,note_added
 *       - in: query
 *         name: from
 *         description: Include events at or after this timestamp.
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: to
 *         description: Include events at or before this timestamp.
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: Customer timeline events returned successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [events, nextCursor]
 *               properties:
 *                 events:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/CustomerTimelineEvent'
 *                 nextCursor:
 *                   type: string
 *                   nullable: true
 *                   description: Cursor for the next page, or null when there are no more events.
 *       400:
 *         description: Invalid or inaccessible cursor.
 *       401:
 *         description: Authentication required.
 *       404:
 *         description: Customer not found in the authenticated organization.
 */
router.get(
  "/customers/:id/timeline",
  requireAuth,
  requireOrganization,
  async (req: Request, res: Response, next: NextFunction) => {
    const { id } = req.params;
    const { cursor, types, from, to } = req.query;

    try {
      // Security: Verify customer belongs to tenant
      const { prisma } = await import("../../lib/prisma");
      const customer = await prisma.client.findFirst({
        where: { id, organizationId: req.user!.organizationId! }
      });
      if (!customer) {
        return next(new AppError(ErrorCode.NOT_FOUND, "Customer not found.", 404));
      }

      const result = await service.getEvents(req.user!.organizationId!, id, {
        cursor: cursor as string,
        types: types ? (types as string).split(",") : undefined,
        from: from ? new Date(from as string) : undefined,
        to: to ? new Date(to as string) : undefined,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /customer-timeline/event-types:
 *   get:
 *     tags: [Customer Timeline]
 *     summary: Get supported timeline event types
 *     description: Returns the registry of all supported producer and event types.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of supported event types.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       producer:
 *                         type: string
 *                       eventType:
 *                         type: string
 *                       description:
 *                         type: string
 */

export default router;
