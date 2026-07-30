import { Router } from "express";

import {
  webhookController,
} from "../controllers/webhook.controller";

import {
  verifyWebhook,
} from "../middleware/verifyWebhook";

const webhookRouter =
  Router();


/**
 * @openapi
 * /webhooks:
 *   post:
 *     tags:
 *       - Webhooks
 *     summary: Receive external webhook events
 *     description: |
 *       Receives webhook events from supported external providers.
 *
 *       Supported Sources:
 *       - CRM
 *       - FACEBOOK
 *       - GOOGLE
 *       - WEBSITE
 *       - FINANCE
 *       - PAYMENTS
 *       - INVOICE
 *       - HR
 *       - ATTENDANCE
 *       - EMPLOYEE
 *       - LEAVE
 *       - PROJECT
 *       - TASK
 *       - MEETING
 *       - MARKETING
 *       - COMMUNICATION
 *       - NOTIFICATION
 *       - DASHBOARD
 *       - ANALYTICS
 *       - INSIGHTS
 *
 *       Incoming payloads are validated, authenticated using webhook signature,
 *       normalized and dispatched to the appropriate module.
 *
 *     operationId: receiveWebhook
 *
 *     security: []
 *
 *     parameters:
 *       - in: header
 *         name: x-webhook-source
 *         required: true
 *         schema:
 *           type: string
 *           enum:
 *             - CRM
 *             - FACEBOOK
 *             - GOOGLE
 *             - WEBSITE
 *             - FINANCE
 *             - PAYMENTS
 *             - INVOICE
 *             - HR
 *             - ATTENDANCE
 *             - EMPLOYEE
 *             - LEAVE
 *             - PROJECT
 *             - TASK
 *             - MEETING
 *             - MARKETING
 *             - COMMUNICATION
 *             - NOTIFICATION
 *             - DASHBOARD
 *             - ANALYTICS
 *             - INSIGHTS
 *
 *       - in: header
 *         name: x-webhook-signature
 *         required: true
 *         schema:
 *           type: string
 *
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - source
 *               - event
 *               - payload
 *             properties:
 *               source:
 *                 type: string
 *                 example: CRM
 *
 *               event:
 *                 type: string
 *                 example: LEAD_CREATED
 *
 *               payload:
 *                 type: object
 *                 additionalProperties: true
 *
 *               metadata:
 *                 type: object
 *                 properties:
 *                   organizationId:
 *                     type: string
 *                     example: org_123456
 *
 *                   externalId:
 *                     type: string
 *                     example: crm_lead_001
 *
 *                   requestId:
 *                     type: string
 *                     example: req_123456
 *
 *                   timestamp:
 *                     type: string
 *                     format: date-time
 *
 *     responses:
 *       200:
 *         description: Webhook processed successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *
 *                 requestId:
 *                   type: string
 *                   example: req_123456
 *
 *                 message:
 *                   type: string
 *                   example: Webhook processed successfully.
 *
 *                 data:
 *                   type: object
 *
 *       400:
 *         description: Invalid webhook payload.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *
 *       401:
 *         description: Invalid webhook signature.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *
 *       404:
 *         description: Webhook handler not found.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *
 *       500:
 *         description: Internal server error.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
webhookRouter.post(
  "/",
  verifyWebhook,
  webhookController.receive.bind(
    webhookController
  )
);

export {
  webhookRouter,
};