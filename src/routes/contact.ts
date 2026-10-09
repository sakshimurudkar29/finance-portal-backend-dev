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
import {
  mergeContactSchema,
  listDuplicateContactSchema,
} from "../validators/contactDuplicate.validator";

import {
  mergeContact,
} from "../services/duplicate-contact/mergeContact.service";

import {
  findContactDuplicates,
} from "../services/duplicate-contact/contactDuplicateFinder.service";
import {
  validateCompany,
} from "../services/relationshipValidation.service";
import {
  bulkContactUpdateSchema,
  bulkDeleteSchema,
} from "../validators/bulk.validator";


export const contactRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

const contactSourceSchema = z.enum([
  "Website", "Referral", "LinkedIn", "Cold Outreach", "Event", "Other",
]);
const contactStatusSchema = z.enum([
  "Active", "Inactive", "Lead", "Customer", "Partner",
]);

// =====================
// Validation Schemas
// =====================

const createContactSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
  position: z.string().max(200).optional().nullable(),
  city: z.string().max(200).optional().nullable(),
  source: contactSourceSchema.optional().nullable(),
  status: contactStatusSchema.optional().default("Lead"),
  notes: z.string().max(10_000).optional().nullable(),
});

const updateContactSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
  position: z.string().max(200).optional().nullable(),
  city: z.string().max(200).optional().nullable(),
  source: contactSourceSchema.optional().nullable(),
  status: contactStatusSchema.optional(),
  notes: z.string().max(10_000).optional().nullable(),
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
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 50, default: 10 }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: companyId
 *         schema: { type: string }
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
 *                 nullable: true
 *               position: { type: string, nullable: true, example: HVJH }
 *               city: { type: string, nullable: true, example: Lauriya }
 *               source: { type: string, nullable: true, enum: [Website, Referral, LinkedIn, Cold Outreach, Event, Other], example: Referral }
 *               status: { type: string, enum: [Active, Inactive, Lead, Customer, Partner], default: Lead, example: Lead }
 *               notes: { type: string, nullable: true, example: "Potential client, interested in ERP solution." }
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
        position: input.position ?? null,
        city: input.city ?? null,
        source: input.source ?? null,
        status: input.status,
        notes: input.notes ?? null,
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
      await validateCompany(
        input.companyId,
        user.organizationId
      );
    }



    //CREATE CONTACT same and safe
    const contact = await prisma.contact.create({
      data: {
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        position: input.position ?? null,
        city: input.city ?? null,
        source: input.source ?? null,
        status: input.status ?? null,
        notes: input.notes ?? null,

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
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 50, default: 10 }
 *       - in: query
 *         name: search
 *         description: Search name, email, phone, company name, city, source, or status.
 *         schema: { type: string }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [Active, Inactive, Lead, Customer, Partner] }
 *       - in: query
 *         name: source
 *         schema: { type: string, enum: [Website, Referral, LinkedIn, Cold Outreach, Event, Other] }
 *       - in: query
 *         name: companyId
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Paginated contact list. Each item contains both `company` and the frontend-friendly `companyName` alias.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id: { type: string }
 *                       name: { type: string }
 *                       email: { type: string, nullable: true }
 *                       phone: { type: string, nullable: true }
 *                       position: { type: string, nullable: true }
 *                       city: { type: string, nullable: true }
 *                       source: { type: string, nullable: true }
 *                       status: { type: string, enum: [Active, Inactive, Lead, Customer, Partner] }
 *                       notes: { type: string, nullable: true }
 *                       companyId: { type: string, nullable: true }
 *                       companyName: { type: string, nullable: true }
 *                       company:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id: { type: string }
 *                           name: { type: string }
 *                       createdAt: { type: string, format: date-time }
 *                       updatedAt: { type: string, format: date-time }
 *                 pagination:
 *                   $ref: '#/components/schemas/PaginationMeta'
 */
contactRouter.get("/get-contacts", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const schema = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(10),
      search: z.string().optional(),
      companyId: z.string().optional(),
      source: contactSourceSchema.optional(),
      status: contactStatusSchema.optional(),
    });

    const { page, limit, search, companyId, source, status } = schema.parse(req.query);
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId: user.organizationId,
    };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
        { source: { contains: search, mode: "insensitive" } },
        { status: { contains: search, mode: "insensitive" } },
        { company: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    if (companyId) {
      where.companyId = companyId;
    }
    if (source) where.source = source;
    if (status) where.status = status;

    const [contacts, total] = await Promise.all([
      prisma.contact.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          position: true,
          city: true,
          source: true,
          status: true,
          notes: true,
          companyId: true,
          createdAt: true,
          updatedAt: true,
          company: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      }),
      prisma.contact.count({ where }),
    ]);

    // Keep scalar values convenient for table/calendar-style frontend views,
    // while retaining the nested company object for existing consumers.
    return res.json({
      data: contacts.map((contact) => ({
        ...contact,
        companyName: contact.company?.name ?? null,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1,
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
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        position: true,
        city: true,
        source: true,
        status: true,
        notes: true,
        companyId: true,
        createdAt: true,
        updatedAt: true,
        company: {
          select: {
            id: true,
            name: true,
            industry: true,
          },
        },
        client: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!contact) {
      return res.status(404).json({ success: false, message: "Contact not found" });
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
    
    if (input.companyId !== undefined) {
      await validateCompany(
        input.companyId,
        user.organizationId
      );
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

    const updated = await prisma.contact.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.companyId !== undefined ? { companyId: input.companyId } : {}),
        ...(input.position !== undefined ? { position: input.position } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.source !== undefined ? { source: input.source } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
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
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        createdAt: true,
        company: {
          select: {
            name: true,
          },
        },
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

//get duplicate contacts
/**
 * @openapi
 * /api/contact/duplicates:
 *   get:
 *     tags:
 *       - Contact
 *     summary: List Duplicate Contacts
 *     description: |
 *       Returns groups of duplicate contacts within the authenticated user's organization.
 *
 *       Duplicate detection is performed using:
 *
 *       - Email
 *       - Phone Number
 *
 *       For each duplicate group, the oldest contact is suggested as the primary contact.
 *
 *       Supports optional searching and limiting of duplicate groups.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: query
 *         name: search
 *         required: false
 *         description: Search duplicate groups by contact name, email, or phone.
 *         schema:
 *           type: string
 *           example: john
 *
 *       - in: query
 *         name: limit
 *         required: false
 *         description: Maximum number of duplicate groups to return.
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 500
 *           default: 100
 *
 *     responses:
 *       200:
 *         description: Duplicate contact groups retrieved successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       value:
 *                         type: string
 *                         example: john@gmail.com
 *                       reason:
 *                         type: string
 *                         enum:
 *                           - email
 *                           - phone
 *                       totalRecords:
 *                         type: integer
 *                         example: 3
 *                       primaryContact:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           organizationId:
 *                             type: string
 *                           name:
 *                             type: string
 *                           email:
 *                             type: string
 *                             nullable: true
 *                           phone:
 *                             type: string
 *                             nullable: true
 *                           companyId:
 *                             type: string
 *                             nullable: true
 *                           clientId:
 *                             type: string
 *                             nullable: true
 *                           createdAt:
 *                             type: string
 *                             format: date-time
 *                           updatedAt:
 *                             type: string
 *                             format: date-time
 *                       duplicates:
 *                         type: array
 *                         items:
 *                           type: object
 *                           properties:
 *                             id:
 *                               type: string
 *                             organizationId:
 *                               type: string
 *                             name:
 *                               type: string
 *                             email:
 *                               type: string
 *                               nullable: true
 *                             phone:
 *                               type: string
 *                               nullable: true
 *                             companyId:
 *                               type: string
 *                               nullable: true
 *                             clientId:
 *                               type: string
 *                               nullable: true
 *                             createdAt:
 *                               type: string
 *                               format: date-time
 *                             updatedAt:
 *                               type: string
 *                               format: date-time
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     total:
 *                       type: integer
 *                       example: 5
 *                     returned:
 *                       type: integer
 *                       example: 5
 *                     limit:
 *                       type: integer
 *                       example: 100
 *                     hasMore:
 *                       type: boolean
 *                       example: false
 *
 *       400:
 *         description: Invalid query parameters.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: User does not have permission to view duplicate contacts.
 *
 *       500:
 *         description: Internal server error.
 */
contactRouter.get(
  "/duplicates",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (
        !canPerform(
          user,
          Action.LEAD_READ_ALL
        )
      ) {
        return next(
          AppError.forbidden(
            "You do not have permission to view duplicate contacts."
          )
        );
      }

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization"
          )
        );
      }

      const query =
        listDuplicateContactSchema.parse(
          req.query
        );

      const result =
        await findContactDuplicates({
          organizationId:
            user.organizationId,
          search:
            query.search,
          limit:
            query.limit,
        });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

//merge contacts
/**
 * @openapi
 * /api/contact/merge:
 *   post:
 *     tags:
 *       - Contact
 *     summary: Merge Duplicate Contacts
 *     description: |
 *       Merges two duplicate contacts within the authenticated user's organization.
 *
 *       During the merge:
 *
 *       - Nullable fields are merged into the primary contact.
 *       - Emails are reassigned.
 *       - Calls are reassigned.
 *       - Meetings are reassigned.
 *       - Deals are reassigned.
 *       - WhatsApp conversations are reassigned.
 *       - The duplicate contact is deleted.
 *       - An organization activity is created.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - primaryContactId
 *               - duplicateContactId
 *             properties:
 *               primaryContactId:
 *                 type: string
 *                 example: cmf3m9v0v0001abc123xyz789
 *               duplicateContactId:
 *                 type: string
 *                 example: cmf3m9v0v0002abc123xyz789
 *
 *     responses:
 *       200:
 *         description: Duplicate contact merged successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 mergedContactId:
 *                   type: string
 *                 message:
 *                   type: string
 *                   example: Duplicate contact merged successfully.
 *                 contact:
 *                   type: object
 *
 *       400:
 *         description: Invalid request.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: User does not have permission to merge contacts.
 *
 *       404:
 *         description: Contact not found.
 *
 *       500:
 *         description: Internal server error.
 */
contactRouter.post(
  "/merge",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (
        !canPerform(
          user,
          Action.LEAD_UPDATE_ALL
        )
      ) {
        return next(
          AppError.forbidden(
            "You do not have permission to merge contacts."
          )
        );
      }

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization"
          )
        );
      }

      const input =
        mergeContactSchema.parse(
          req.body
        );

      const result =
        await mergeContact({
          organizationId:
            user.organizationId,
          mergedById:
            user.userId,
          primaryContactId:
            input.primaryContactId,
          duplicateContactId:
            input.duplicateContactId,
        });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/contact/bulk-update:
 *   patch:
 *     tags: [Contact]
 *     summary: Bulk update contacts
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *               - data
 *             properties:
 *               ids:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 500
 *                 items:
 *                   type: string
 *               data:
 *                 type: object
 *                 properties:
 *                   companyId:
 *                     type: string
 *                     nullable: true
 *     responses:
 *       200:
 *         description: Contacts updated successfully
 *       400:
 *         description: Validation error
 */
contactRouter.patch(
  "/bulk-update",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization"
          )
        );
      }

      const {
        ids,
        data,
      } =
        bulkContactUpdateSchema.parse(
          req.body
        );

      if (data.companyId) {
        await validateCompany(
          data.companyId,
          user.organizationId
        );
      }

      const result =
        await prisma.contact.updateMany({
          where: {
            id: {
              in: ids,
            },
            organizationId:
              user.organizationId,
          },
          data,
        });

      return res.json({
        success: true,
        affectedRows:
          result.count,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/contact/bulk-delete:
 *   delete:
 *     tags: [Contact]
 *     summary: Bulk delete contacts
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *             properties:
 *               ids:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 500
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Contacts deleted successfully
 */
contactRouter.delete(
  "/bulk-delete",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization"
          )
        );
      }

      const { ids } =
        bulkDeleteSchema.parse(
          req.body
        );

      const result =
        await prisma.contact.deleteMany({
          where: {
            id: {
              in: ids,
            },
            organizationId:
              user.organizationId,
          },
        });

      return res.json({
        success: true,
        affectedRows:
          result.count,
      });
    } catch (err) {
      return next(err);
    }
  }
);
