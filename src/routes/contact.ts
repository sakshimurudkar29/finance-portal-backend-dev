import { Router } from "express";
import multer from "multer";              
import csv from "csv-parser";             
import { Readable } from "stream";        
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { canPerform } from "../services/permissionService";
import { Action } from "../types/permissions";
import { AppError } from "../shared/error";
import { Prisma } from "@prisma/client";

export const contactRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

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

// IMPORT CONTACTS CSV
/**
 * @openapi
 * /api/contact/import:
 *   post:
 *     tags: [Contact]
 *     summary: Import contacts via CSV file
 *     description: Upload a CSV file to bulk import contacts. Supports company mapping and validation.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - file
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: CSV file containing contacts
 *     responses:
 *       200:
 *         description: Contacts import completed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                 totalRows:
 *                   type: integer
 *                 inserted:
 *                   type: integer
 *                 rejected:
 *                   type: integer
 *                 rejectedRows:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       rowNumber:
 *                         type: integer
 *                       reason:
 *                         type: string
 *                       row:
 *                         type: object
 *       400:
 *         description: Bad request (missing file or invalid data)
 */
contactRouter.post("/import", upload.single("file"), async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    if (!req.file) {
      return next(AppError.badRequest("CSV file required"));
    }

    const rows: any[] = [];

    await new Promise<void>((resolve, reject) => {
      Readable.from(req.file!.buffer)
        .pipe(csv())
        .on("data", (data) => rows.push(data))
        .on("end", resolve)
        .on("error", reject);
    });

    // normalize headers + ensure string values
    const normalizedRows = rows.map((row: any) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          String(key).toLowerCase().trim(),
          typeof value === "string" ? value : String(value ?? ""),
        ])
      )
    );

    // companies
    const companies = await prisma.company.findMany({
      where: { organizationId: user.organizationId },
    });

    const companyMap = new Map(
      companies.map((c) => [c.name.toLowerCase().trim(), c.id])
    );

    const validRows: any[] = [];
    const rejectedRows: any[] = [];

    normalizedRows.forEach((row: any, index: number) => {

      if (!row.name) {
        rejectedRows.push({
          rowNumber: index + 1,
          reason: "Missing name",
          row,
        });
        return;
      }

      let companyId = null;

      if (row.company) {
        const key = String(row.company).toLowerCase().trim();

        // only link if exists (NO rejection)
        if (companyMap.has(key)) {
          companyId = companyMap.get(key);
        }
        //removed rejection logic here
      }

      validRows.push({
        name: String(row.name),
        email: row.email ? String(row.email) : null,
        phone: row.phone ? String(row.phone) : null,
        companyId,
        organizationId: user.organizationId,
      });
    });

    await prisma.contact.createMany({
      data: validRows,
      skipDuplicates: true,
    });

    return res.json({
      message: "Contacts import completed",
      totalRows: rows.length,
      inserted: validRows.length,
      rejected: rejectedRows.length,
      rejectedRows,
    });

  } catch (err) {
    return next(err);
  }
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

/**
 * @openapi
 * /api/contact/export:
 *   get:
 *     tags:
 *       - Contact
 *     summary: Export contacts as CSV
 *     description: |
 *       Downloads contacts for the authenticated user's organization as a CSV file.
 *       Supports optional filtering by company and search (name, email, phone).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: companyId
 *         schema:
 *           type: string
 *         description: Filter contacts by company ID
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search contacts by name, email, or phone
 *     responses:
 *       200:
 *         description: CSV file containing contacts data
 *         headers:
 *           Content-Type:
 *             schema:
 *               type: string
 *               example: text/csv
 *           Content-Disposition:
 *             schema:
 *               type: string
 *               example: attachment; filename="contacts-2026-06-17.csv"
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
 *       400:
 *         description: Invalid organization
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
contactRouter.get("/export", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const { companyId, search } = req.query;

    const where: Prisma.ContactWhereInput = {
      organizationId: user.organizationId,
    };

    //company filter
    if (companyId && typeof companyId === "string") {
      where.companyId = companyId;
    }

    //search filter
    if (search && typeof search === "string") {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
      ];
    }

    const contacts = await prisma.contact.findMany({
      where,
      include: {
        company: true,
      },
    });

    //CLEAN FORMAT 
    const formatted = contacts.map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email || "N/A",
      phone: c.phone || "N/A",
      company: c.company?.name || "N/A",
      createdAt: c.createdAt.toISOString(),
    }));
     if (formatted.length === 0) {
      const emptyCSV = `id,name,email,phone,company,createdAt\n`;

      res.header("Content-Type", "text/csv");
      res.attachment(`contacts-${new Date().toISOString()}.csv`);

      return res.send(emptyCSV);
    }

    const { generateCSV } = await import("../utils/csv");
    const csv = generateCSV(formatted);

    res.header("Content-Type", "text/csv");

    //dynamic filename
    res.attachment(`contacts-${new Date().toISOString()}.csv`);

    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});