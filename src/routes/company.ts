import { Router } from "express";
import multer from "multer";
import csv from "csv-parser";
import { Readable } from "stream";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { bulkCompanyUpdateSchema, bulkDeleteSchema } from "../validators/bulk.validator";

export const companyRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

// Validation Schemas
const createCompanySchema = z.object({
  name: z.string().min(1),
  industry: z.string().optional().nullable(),
  website: z.string().url().optional().nullable(),
});

const updateCompanySchema = z.object({
  name: z.string().min(1).optional(),
  industry: z.string().optional().nullable(),
  website: z.string().url().optional().nullable(),
});

// IMPORT COMPANIES CSV
/**
 * @openapi
 * /api/company/import:
 *   post:
 *     tags: [Company]
 *     summary: Import companies via CSV file
 *     description: Upload a CSV file to bulk import companies with validation.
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
 *                 description: CSV file containing companies
 *     responses:
 *       200:
 *         description: Companies import completed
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
companyRouter.post("/import", upload.single("file"), async (req, res, next) => {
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

    //normalize headers
    const normalizedRows = rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key.toLowerCase().trim(),
          value,
        ])
      )
    );

    const validRows: any[] = [];
    const rejectedRows: any[] = [];

    //validation
    normalizedRows.forEach((row, index) => {
      if (!row.name) {
        rejectedRows.push({
          rowNumber: index + 1,
          reason: "Missing name",
          row,
        });
        return;
      }

      validRows.push({
        name: row.name,
        industry: row.industry || null,
        website: row.website || null,
        organizationId: user.organizationId,
      });
    });

    await prisma.company.createMany({
      data: validRows,
    });

    return res.json({
      message: "Companies import completed",
      totalRows: rows.length,
      inserted: validRows.length,
      rejected: rejectedRows.length,
      rejectedRows,
    });

  } catch (err) {
    return next(err);
  }
});

// CREATE COMPANY

/**
 * @openapi
 * /api/company/create:
 *   post:
 *     tags: [Company]
 *     summary: Create a company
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
 *               industry:
 *                 type: string
 *               website:
 *                 type: string
 *     responses:
 *       201:
 *         description: Company created
 */
companyRouter.post("/create", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = createCompanySchema.parse(req.body);

    const company = await prisma.company.create({
      data: {
        name: input.name,
        industry: input.industry ?? null,
        website: input.website ?? null,
        organizationId: user.organizationId,
      },
    });

    return res.status(201).json(company);
  } catch (err) {
    return next(err);
  }
});

// GET COMPANIES

/**
 * @openapi
 * /api/company/get-companies:
 *   get:
 *     tags: [Company]
 *     summary: Get companies   
 *     security:
 *       - bearerAuth: []
 *     parameters:              
 *       - in: query
 *         name: page
 *         schema:
 *           type: number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: number
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 50
 *           default: 10
 *     responses:               
 *       200:
 *         description: Paginated company list with frontend-friendly contact and deal counts.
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
 *                       industry: { type: string, nullable: true }
 *                       website: { type: string, nullable: true }
 *                       contactCount: { type: integer }
 *                       dealCount: { type: integer }
 *                 pagination:
 *                   $ref: '#/components/schemas/PaginationMeta'
 */
companyRouter.get("/get-companies", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const schema = z.object({
      page: z.coerce.number().default(1),
      limit: z.coerce.number().max(50).default(10),
      search: z.string().optional(),
    });

    const { page, limit, search } = schema.parse(req.query);
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId: user.organizationId,
    };

    if (search) {
      where.name = { contains: search, mode: "insensitive" };
    }

    const [companies, total] = await Promise.all([
      prisma.company.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          industry: true,
          website: true,
          createdAt: true,
          _count: {
            select: {
              contacts: true,
              Deal: true,
            },
          },
        },
      }),
      prisma.company.count({ where }),
    ]);

    // Keep the list contract aligned with Contacts. The flattened count fields
    // are additive aliases for frontend tables that do not consume Prisma's
    // internal `_count` shape.
    return res.json({
      data: companies.map((company) => ({
        ...company,
        contactCount: company._count.contacts,
        dealCount: company._count.Deal,
      })),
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

// GET SINGLE COMPANY


/**
 * @openapi
 * /api/company/get-company/{id}:
 *   get:
 *     tags: [Company]
 *     summary: Get single company   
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
 *         description: Company found
 *       404:
 *         description: Company not found
 */
companyRouter.get("/get-company/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const company = await prisma.company.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        name: true,
        industry: true,
        website: true,
        createdAt: true,
        updatedAt: true,
        contacts: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        Deal: {
          select: {
            id: true,
            name: true,
            amount: true,
            stage: true,
          },
        },
        _count: {
          select: {
            contacts: true,
            Deal: true,
          },
        },
      },
    });

    if (!company) {
      return next(AppError.notFound("Company not found"));
    }

    return res.json(company);
  } catch (err) {
    return next(err);
  }
});

// UPDATE COMPANY
/**
 * @openapi
 * /api/company/update-company/{id}:
 *   patch:
 *     tags: [Company]
 *     summary: Update company     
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
 *               industry:
 *                 type: string
 *               website:
 *                 type: string
 *     responses:                  
 *       200:
 *         description: Company updated
 */
companyRouter.patch("/update-company/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const input = updateCompanySchema.parse(req.body);

    const existing = await prisma.company.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
    });

    if (!existing) {
      return next(AppError.notFound("Company not found"));
    }

    const updated = await prisma.company.update({
      where: { id },
      data: input,
    });

    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

// DELETE COMPANY
/**
 * @openapi
 * /api/company/delete-company/{id}:
 *   delete:
 *     tags: [Company]
 *     summary: Delete company     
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
 *         description: Company deleted
 *       404:
 *         description: Not found
 */
companyRouter.delete("/delete-company/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const existing = await prisma.company.findFirst({
      where: {
        id,
        organizationId: user.organizationId,
      },
    });

    if (!existing) {
      return next(AppError.notFound("Company not found"));
    }

    const relations = await prisma.company.findFirst({
      where: {
        id,
      },
      select: {
        _count: {
          select: {
            contacts: true,
            Deal: true,
          },
        },
      },
    });

    if (
      relations?._count.contacts ||
      relations?._count.Deal
    ) {
      return next(
        AppError.badRequest(
          "Company has active relationships"
        )
      );
    }

    await prisma.company.delete({ where: { id } });

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
});


// GET CONTACTS OF COMPANY
/**
 * @openapi
 * /api/company/{id}/contacts:
 *   get:
 *     tags: [Company]
 *     summary: Get contacts of a company   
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
 *         description: List of contacts
 */
companyRouter.get("/:id/contacts", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const contacts = await prisma.contact.findMany({
      where: {
        companyId: id,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        createdAt: true,
      },
    });

    return res.json(contacts);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/company/bulk-update:
 *   patch:
 *     tags: [Company]
 *     summary: Bulk update companies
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
 *                 items:
 *                   type: string
 *               data:
 *                 type: object
 *                 properties:
 *                   industry:
 *                     type: string
 *                     nullable: true
 *                   website:
 *                     type: string
 *                     nullable: true
 *     responses:
 *       200:
 *         description: Companies updated successfully
 */
companyRouter.patch(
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
        bulkCompanyUpdateSchema.parse(
          req.body
        );

      const result =
        await prisma.company.updateMany({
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
 * /api/company/bulk-delete:
 *   delete:
 *     tags: [Company]
 *     summary: Bulk delete companies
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
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Companies deleted successfully
 */
companyRouter.delete(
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
        await prisma.company.deleteMany({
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
