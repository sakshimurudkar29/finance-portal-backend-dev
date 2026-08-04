import express from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const templateRouter = express.Router();

const createTemplateSchema = z.object({
  name: z.string().min(1),
  subject: z.string().min(1),
  body: z.string().min(1),
});

const updateTemplateSchema = z
  .object({
    name: z.string().min(1).optional(),
    subject: z.string().min(1).optional(),
    body: z.string().min(1).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required to update a template.",
  });

const templateIdSchema = z.object({ id: z.string().cuid() });

async function findTemplatesForOrg(organizationId: string) {
  return prisma.emailTemplate.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * @openapi
 * /templates:
 *   post:
 *     tags: [Templates]
 *     summary: Create a new email template
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, subject, body]
 *             properties:
 *               name:
 *                 type: string
 *                 example: welcome_email
 *               subject:
 *                 type: string
 *                 example: Welcome to Zyoris!
 *               body:
 *                 type: string
 *                 example: Hi {{name}}, thank you for joining Zyoris. We're excited to have you!
 *     responses:
 *       201:
 *         description: Template created successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/EmailTemplate"
 *       400:
 *         description: Invalid request body
 */
templateRouter.post("/", async (req, res, next) => {
  try {
    const user = req.user!;
    const input = createTemplateSchema.parse(req.body);

    const template = await prisma.emailTemplate.create({
      data: {
        organizationId: user.organizationId!,
        name: input.name,
        subject: input.subject,
        body: input.body,
      },
    });

    return res.status(201).json(template);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /templates/create:
 *   post:
 *     tags: [Templates]
 *     summary: Create a new email template (compatibility path)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, subject, body]
 *             properties:
 *               name:
 *                 type: string
 *                 example: welcome_email
 *               subject:
 *                 type: string
 *                 example: Welcome to Zyoris!
 *               body:
 *                 type: string
 *                 example: Hi {{name}}, thank you for joining Zyoris. We're excited to have you!
 *     responses:
 *       201:
 *         description: Template created successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/EmailTemplate"
 *       400:
 *         description: Invalid request body
 */
templateRouter.post("/create", async (req, res, next) => {
  try {
    const user = req.user!;
    const input = createTemplateSchema.parse(req.body);

    const template = await prisma.emailTemplate.create({
      data: {
        organizationId: user.organizationId!,
        name: input.name,
        subject: input.subject,
        body: input.body,
      },
    });

    return res.status(201).json(template);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /templates:
 *   get:
 *     tags: [Templates]
 *     summary: Get email templates for the current organization
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: List of templates
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: "#/components/schemas/EmailTemplate"
 */
templateRouter.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    const templates = await findTemplatesForOrg(user.organizationId!);
    return res.json(templates);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /templates/get-templates:
 *   get:
 *     tags: [Templates]
 *     summary: Get email templates for the current organization (compatibility path)
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: List of templates
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: "#/components/schemas/EmailTemplate"
 */
templateRouter.get("/get-templates", async (req, res, next) => {
  try {
    const user = req.user!;
    const templates = await findTemplatesForOrg(user.organizationId!);
    return res.json(templates);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /templates/{id}:
 *   get:
 *     tags: [Templates]
 *     summary: Get a single email template by ID
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Template found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/EmailTemplate"
 *       404:
 *         description: Template not found
 */
templateRouter.get("/:id", async (req, res, next) => {
  try {
    const { id } = templateIdSchema.parse(req.params);
    const user = req.user!;
    const template = await prisma.emailTemplate.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!template) {
      return next(AppError.notFound("Email template not found."));
    }

    return res.json(template);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /templates/{id}:
 *   put:
 *     tags: [Templates]
 *     summary: Update an existing email template
 *     security: [{ bearerAuth: [] }]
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
 *               name:
 *                 type: string
 *                 example: welcome_email
 *               subject:
 *                 type: string
 *                 example: Welcome to Zyoris!
 *               body:
 *                 type: string
 *                 example: Hi {{name}}, thank you for joining Zyoris. We're excited to have you!
 *     responses:
 *       200:
 *         description: Template updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/EmailTemplate"
 *       400:
 *         description: Invalid request body
 *       404:
 *         description: Template not found
 */
templateRouter.put("/:id", async (req, res, next) => {
  try {
    const { id } = templateIdSchema.parse(req.params);
    const user = req.user!;
    const input = updateTemplateSchema.parse(req.body);

    const existing = await prisma.emailTemplate.findFirst({
      where: { id, organizationId: user.organizationId! },
    });
    if (!existing) {
      return next(AppError.notFound("Email template not found."));
    }

    const updated = await prisma.emailTemplate.update({
      where: { id },
      data: input,
    });

    return res.json(updated);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /templates/{id}:
 *   delete:
 *     tags: [Templates]
 *     summary: Delete an email template
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Template deleted successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *       404:
 *         description: Template not found
 */
templateRouter.delete("/:id", async (req, res, next) => {
  try {
    const { id } = templateIdSchema.parse(req.params);
    const user = req.user!;
    const existing = await prisma.emailTemplate.findFirst({
      where: { id, organizationId: user.organizationId! },
    });
    if (!existing) {
      return next(AppError.notFound("Email template not found."));
    }

    await prisma.emailTemplate.delete({ where: { id } });
    return res.json({ success: true, message: "Email template deleted successfully." });
  } catch (err) {
    next(err);
  }
});
