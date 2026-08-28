import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { CUSTOMER_EVENT_PRODUCERS, CustomerEventProducer } from "../contracts/customerTimelineEvent.contract";
import { emitCustomerTimelineEvent } from "../services/customerTimelineProducer.service";

const router = Router();
const producerInputSchema = z.object({
  entityId: z.string().trim().min(1),
  sourceEventId: z.string().trim().min(1),
  eventType: z.string().trim().min(1),
  source: z.string().trim().min(1),
  occurredAt: z.string().datetime().optional(),
  channel: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  payloadVersion: z.string().optional(),
  metadata: z.unknown().optional(),
  externalId: z.string().optional(),
  provenance: z.record(z.unknown()).optional(),
  relatedEntityIds: z.array(z.string()).optional(),
  actorId: z.string().optional(),
  actorName: z.string().optional(),
});

/**
 * @openapi
 * /internal/customer-events/activity:
 *   post:
 *     tags: [Customer Timeline Producers]
 *     summary: Emit an activity timeline event
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CustomerTimelineProducerRequest' }
 *     responses:
 *       201: { description: Timeline event created or already present, content: { application/json: { schema: { $ref: '#/components/schemas/CustomerTimelineEvent' } } } }
 *       400: { description: Invalid event or unresolved customer identity }
 * /internal/customer-events/deal:
 *   post:
 *     tags: [Customer Timeline Producers]
 *     summary: Emit a deal timeline event
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CustomerTimelineProducerRequest' }
 *     responses:
 *       201: { description: Timeline event created or already present, content: { application/json: { schema: { $ref: '#/components/schemas/CustomerTimelineEvent' } } } }
 * /internal/customer-events/task:
 *   post:
 *     tags: [Customer Timeline Producers]
 *     summary: Emit a task timeline event
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CustomerTimelineProducerRequest' }
 *     responses:
 *       201: { description: Timeline event created or already present, content: { application/json: { schema: { $ref: '#/components/schemas/CustomerTimelineEvent' } } } }
 * /internal/customer-events/invoice:
 *   post:
 *     tags: [Customer Timeline Producers]
 *     summary: Emit an invoice timeline event
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CustomerTimelineProducerRequest' }
 *     responses:
 *       201: { description: Timeline event created or already present, content: { application/json: { schema: { $ref: '#/components/schemas/CustomerTimelineEvent' } } } }
 * /internal/customer-events/payment:
 *   post:
 *     tags: [Customer Timeline Producers]
 *     summary: Emit a payment timeline event
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CustomerTimelineProducerRequest' }
 *     responses:
 *       201: { description: Timeline event created or already present, content: { application/json: { schema: { $ref: '#/components/schemas/CustomerTimelineEvent' } } } }
 */
async function emit(req: Request, res: Response, next: NextFunction, producer: CustomerEventProducer) {
  try {
    const input = producerInputSchema.parse(req.body);
    const event = await emitCustomerTimelineEvent({
      ...input,
      producer,
      organizationId: req.user!.organizationId!,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : undefined,
      metadata: input.metadata as never,
      provenance: input.provenance as never,
    });
    return res.status(201).json(event);
  } catch (error) {
    return next(error);
  }
}

for (const producer of CUSTOMER_EVENT_PRODUCERS) {
  router.post(`/${producer}`, (req, res, next) => emit(req, res, next, producer));
}

export default router;
