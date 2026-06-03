import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { canPerform } from "../services/permissionService";
import { Action } from "../types/permissions";
import { AppError } from "../shared/error";

export const contactRouter = Router();

// =====================
// Validation Schemas
// =====================

const createContactSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
});

const updateContactSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
});

// CREATE CONTACT

/**
 * @openapi
 * /api/contact/create:
 *   post:
 *     tags: [Contact]
 *     summary: Create a contact
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               phone:
 *                 type: string
 *               companyId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Contact created
 */


/*contactRouter.post("/create", async (req, res, next) => {
  try {
    console.log("BODY:", req.body);
    console.log("USER:", req.user);

    const user = req.user!;

    // ensure organizationId exists
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    //validate input
    const input = createContactSchema.parse(req.body);

    const contact = await prisma.contact.create({
      data: {
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        companyId: input.companyId ?? null,
        organizationId: user.organizationId, // now safe
      },
    });

    return res.status(201).json(contact);

  } catch (err) {
    console.error("ROUTE ERROR:", err); 
    return next(err);
  }
});*/

// VALIDATE companyId
contactRouter.post("/create", async (req, res, next) => {
  try {
    console.log("BODY:", req.body);
    console.log("USER:", req.user);

    const user = req.user!;

    // ensure organizationId exists
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    //  validate input (same as before)
    const input = createContactSchema.parse(req.body);


   
    // VALIDATE companyId
    if (input.companyId) {
      const company = await prisma.company.findFirst({
        where: {
          id: input.companyId,
          organizationId: user.organizationId, //ensures same org
        },
      });

      //if company not found or belongs to another org
      if (!company) {
        return next(AppError.badRequest("Invalid companyId"));
      }
    }
   


    //CREATE CONTACT same and safe
    const contact = await prisma.contact.create({
      data: {
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,

        // existing line (no change, just now validated)
        companyId: input.companyId ?? null,

        organizationId: user.organizationId,
      },
    });

    return res.status(201).json(contact);

  } catch (err) {
    console.error("ROUTE ERROR:", err);
    return next(err);
  }
});



// GET CONTACTS (Paginated + Filter)

/**
 * @openapi
 * /api/contact/get-contacts:
 *   get:
 *     tags: [Contact]
 *     summary: Get all contacts
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of contacts
 */
contactRouter.get("/get-contacts", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const schema = z.object({
      page: z.coerce.number().default(1),
      limit: z.coerce.number().max(50).default(10),
      search: z.string().optional(),
      companyId: z.string().optional(),
    });

    const { page, limit, search, companyId } = schema.parse(req.query);
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId: user.organizationId,
    };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
      ];
    }

    if (companyId) {
      where.companyId = companyId;
    }

    const [contacts, total] = await Promise.all([
      prisma.contact.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
      }),
      prisma.contact.count({ where }),
    ]);

    return res.json({
      data: contacts,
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


// GET SINGLE CONTACT

/**
 * @openapi
 * /api/contact/get-contact/{id}:
 *   get:
 *     tags: [Contact]
 *     summary: Get single contact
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
 *         description: Contact found
 *       404:
 *         description: Not found
 */
contactRouter.get("/get-contact/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const contact = await prisma.contact.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
    });

    if (!contact) {
      return next(AppError.notFound("Contact not found"));
    }

    return res.json(contact);
  } catch (err) {
    return next(err);
  }
});


// UPDATE CONTACT

/**
 * @openapi
 * /api/contact/update-contact/{id}:
 *   patch:
 *     tags: [Contact]
 *     summary: Update contact
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               phone:
 *                 type: string
 *     responses:
 *       200:
 *         description: Updated
 */
contactRouter.patch("/update-contact/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const input = updateContactSchema.parse(req.body);

    const existing = await prisma.contact.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
    });

    if (!existing) {
      return next(AppError.notFound("Contact not found"));
    }

    const updated = await prisma.contact.update({
      where: { id },
      data: {
        name: input.name ?? existing.name,
        email: input.email ?? existing.email,
        phone: input.phone ?? existing.phone,
        companyId: input.companyId ?? existing.companyId,
      },
    });

    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});


// DELETE CONTACT

/**
 * @openapi
 * /api/contact/delete-contact/{id}:
 *   delete:
 *     tags: [Contact]
 *     summary: Delete contact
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
 *         description: Deleted
 */
contactRouter.delete("/delete-contact/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const existing = await prisma.contact.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
    });

    if (!existing) {
      return next(AppError.notFound("Contact not found"));
    }

    await prisma.contact.delete({
      where: { id },
    });

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
});