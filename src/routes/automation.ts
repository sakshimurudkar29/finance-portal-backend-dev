import express from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AutomationTrigger, AutomationAction } from "@prisma/client";

export const automationRouter = express.Router();

/**
 * @openapi
 * /automation/rules:
 *   get:
 *     tags: [Automation]
 *     summary: Get all automation rules
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of automation rules
 */
automationRouter.get("/rules", async (req, res, next) => {
    try {
        const organizationId = req.user!.organizationId;

        if (!organizationId) {
            return res.status(400).json({ error: "Organization not found" });
        }

        const rules = await prisma.automationWorkflow.findMany({
            where: { organizationId },
            orderBy: { createdAt: "desc" },
        });

        return res.json(rules);
    } catch (err) {
        next(err);
    }
});

/**
 * @openapi
 * /automation/rules:
 *   post:
 *     tags: [Automation]
 *     summary: Create automation rule
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, trigger, action]
 *             properties:
 *               name:
 *                 type: string
 *               trigger:
 *                 type: string
 *                 enum: [LEAD_CREATED, DEAL_WON, LEAVE_APPLIED, TASK_OVERDUE] 
 *               action:
 *                 type: string
 *                 enum: [ASSIGN_USER, ROUND_ROBIN_ASSIGN, SEND_NOTIFICATION, NOTIFY_MANAGER, SEND_REMINDER] 
 *               config:
 *                 type: object
 *     responses:
 *       201:
 *         description: Rule created
 */
automationRouter.post("/rules", async (req, res, next) => {
    try {
        const organizationId = req.user!.organizationId;

        if (!organizationId) {
            return res.status(400).json({ error: "Organization not found" });
        }

        const schema = z.object({
            name: z.string(),
            trigger: z.nativeEnum(AutomationTrigger),
            action: z.nativeEnum(AutomationAction),
            config: z.any().optional(),
        });

        const input = schema.parse(req.body);

        const rule = await prisma.automationWorkflow.create({
            data: {
                organizationId,
                name: input.name,
                trigger: input.trigger,
                action: input.action,
                config: input.config,
            },
        });

        return res.status(201).json(rule);
    } catch (err) {
        next(err);
    }
});

/**
 * @openapi
 * /automation/rules/{id}/toggle:
 *   patch:
 *     tags: [Automation]
 *     summary: Enable or disable automation rule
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
 *             required: [isActive]
 *             properties:
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Rule updated
 */
automationRouter.patch("/rules/:id/toggle", async (req, res, next) => {
    try {
        const organizationId = req.user!.organizationId;
        const { id } = req.params;

        if (!organizationId) {
            return res.status(400).json({ error: "Organization not found" });
        }

        const schema = z.object({
            isActive: z.boolean(),
        });

        const { isActive } = schema.parse(req.body);

        await prisma.automationWorkflow.updateMany({
            where: {
                id,
                organizationId,
            },
            data: { isActive },
        });

        return res.json({ success: true });
    } catch (err) {
        next(err);
    }
});

/**
 * @openapi
 * /automation/rules/{id}:
 *   delete:
 *     tags: [Automation]
 *     summary: Delete automation rule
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
 *         description: Rule deleted
 */
automationRouter.delete("/rules/:id", async (req, res, next) => {
    try {
        const organizationId = req.user!.organizationId;
        const { id } = req.params;

        if (!organizationId) {
            return res.status(400).json({ error: "Organization not found" });
        }

        await prisma.automationWorkflow.deleteMany({
            where: { id, organizationId },
        });

        return res.json({ success: true });
    } catch (err) {
        next(err);
    }
});