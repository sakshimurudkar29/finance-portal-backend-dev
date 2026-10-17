import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
// Temporarily disabled recent WhatsApp template sync imports:
// import { metaWhatsAppService } from "../services/whatsapp/metaWhatsApp.service";
// import { logger } from "../shared/logger";

export const whatsappTemplateRouter = Router();

const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1),
  category: z.string().trim().min(1).max(50).optional(),
  language: z.string().trim().min(1).max(20).optional(),
  status: z
    .enum(["ACTIVE", "INACTIVE", "DRAFT", "PENDING", "APPROVED", "REJECTED"])
    .optional(),
});

const updateTemplateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  body: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).max(50).optional(),
  language: z.string().trim().min(1).max(20).optional(),
  status: z
    .enum(["ACTIVE", "INACTIVE", "DRAFT", "PENDING", "APPROVED", "REJECTED"])
    .optional(),
});

// Temporarily disabled recent WhatsApp template sync schema:
// const syncTemplatesSchema = z
//   .object({
//     businessAccountId: z.string().trim().min(1).optional(),
//   })
//   .optional()
//   .default({});

const idParamSchema = z.object({
  id: z.string().min(1),
});

/**
 * @openapi
 * /whatsapp/templates:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Create a WhatsApp template
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, body]
 *             properties:
 *               name:
 *                 type: string
 *                 example: welcome_template
 *               body:
 *                 type: string
 *                 example: Hi {{1}}, welcome to our service!
 *               category:
 *                 type: string
 *                 example: MARKETING
 *               language:
 *                 type: string
 *                 example: en_US
 *               status:
 *                 type: string
 *                 enum: [ACTIVE, INACTIVE, DRAFT, PENDING, APPROVED, REJECTED]
 *     responses:
 *       201:
 *         description: WhatsApp template created
 */
whatsappTemplateRouter.post("/", requireAuth, async (req, res, next) => {
  try {
    const input = createTemplateSchema.parse(req.body);
    const organizationId = req.user!.organizationId;

    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const template = await prisma.whatsAppTemplate.create({
      data: {
        organizationId,
        name: input.name,
        body: input.body,
        category: input.category ?? "MARKETING",
        language: input.language ?? "en_US",
        status: input.status ?? "ACTIVE",
      },
    });

    return res.status(201).json(template);
  } catch (err) {
    next(err);
  }
});

// Temporarily disabled recent WhatsApp template sync endpoint:
// whatsappTemplateRouter.post("/sync", requireAuth, async (req, res, next) => {
//   try {
//     const organizationId = req.user!.organizationId;
//     if (!organizationId) {
//       return res.status(400).json({ success: false, message: "Organization ID missing" });
//     }
//
//     const input = syncTemplatesSchema.parse(req.body ?? {});
//     const summary = await metaWhatsAppService.syncTemplatesFromMeta(
//       organizationId,
//       input.businessAccountId
//     );
//
//     return res.status(200).json({
//       success: true,
//       ...summary,
//     });
//   } catch (err) {
//     next(err);
//   }
// });

/**
 * @openapi
 * /whatsapp/templates:
 *   get:
 *     tags: [WhatsApp]
 *     summary: List all WhatsApp templates for the organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of WhatsApp templates
 */
whatsappTemplateRouter.get("/", requireAuth, async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    // Temporarily disabled optional Meta template sync on GET /whatsapp/templates:
    // if (req.query.sync === "true" || req.query.sync === "1") {
    //   try {
    //     await metaWhatsAppService.syncTemplatesFromMeta(organizationId);
    //   } catch (syncErr) {
    //     logger.warn(
    //       { err: syncErr, organizationId },
    //       "Optional Meta template sync on GET /whatsapp/templates failed; returning local templates"
    //     );
    //   }
    // }

    const templates = await prisma.whatsAppTemplate.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
    });

    return res.json(templates);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/templates/{id}:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Get a single WhatsApp template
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
 *         description: WhatsApp template found
 *       404:
 *         description: WhatsApp template not found
 */
whatsappTemplateRouter.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const template = await prisma.whatsAppTemplate.findFirst({
      where: { id, organizationId },
    });

    if (!template) {
      return res.status(404).json({ success: false, message: "WhatsApp template not found" });
    }

    return res.json(template);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/templates/{id}:
 *   put:
 *     tags: [WhatsApp]
 *     summary: Update a WhatsApp template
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
 *               name:
 *                 type: string
 *               body:
 *                 type: string
 *               category:
 *                 type: string
 *               language:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [ACTIVE, INACTIVE, DRAFT, PENDING, APPROVED, REJECTED]
 *     responses:
 *       200:
 *         description: WhatsApp template updated
 *       404:
 *         description: WhatsApp template not found
 */
whatsappTemplateRouter.put("/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const input = updateTemplateSchema.parse(req.body);
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.whatsAppTemplate.findFirst({
      where: { id, organizationId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "WhatsApp template not found" });
    }

    const updated = await prisma.whatsAppTemplate.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.body !== undefined ? { body: input.body } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.language !== undefined ? { language: input.language } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    return res.json(updated);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/templates/{id}:
 *   delete:
 *     tags: [WhatsApp]
 *     summary: Delete a WhatsApp template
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
 *         description: WhatsApp template deleted
 *       404:
 *         description: WhatsApp template not found
 */
whatsappTemplateRouter.delete("/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.whatsAppTemplate.findFirst({
      where: { id, organizationId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "WhatsApp template not found" });
    }

    await prisma.whatsAppTemplate.delete({ where: { id } });

    return res.json({ success: true, message: "WhatsApp template deleted" });
  } catch (err) {
    next(err);
  }
});
