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

const nullableText = z.string().trim().min(1).max(500).nullable().optional();
const nullablePhone = z.string().trim().min(7).max(25).nullable().optional();
const nullableEmail = z.string().trim().email().nullable().optional();
const nullableWebsite = z.string().trim().url().nullable().optional();
const nullableGst = z.string().trim().toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, "Invalid GST number")
  .nullable().optional();
const nullablePan = z.string().trim().toUpperCase()
  .regex(/^[A-Z]{5}\d{4}[A-Z]$/, "Invalid PAN number")
  .nullable().optional();
const nullableIfsc = z.string().trim().toUpperCase()
  .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC code")
  .nullable().optional();

// `name` remains supported for existing clients; new clients should send
// `companyName`, matching the frontend's business profile form.
const companyProfileFields = {
  name: z.string().trim().min(1).max(200).optional(),
  companyName: z.string().trim().min(1).max(200).optional(),
  legalName: nullableText,
  businessType: nullableText,
  incorporationDate: z.coerce.date().nullable().optional(),
  industry: nullableText,
  status: z.enum(["Active", "Inactive"]).optional(),
  companySize: nullableText,
  description: z.string().trim().max(10_000).nullable().optional(),
  addressLine1: nullableText,
  addressLine2: nullableText,
  city: nullableText,
  state: nullableText,
  pincode: z.string().trim().min(3).max(20).nullable().optional(),
  country: nullableText,
  phone: nullablePhone,
  email: nullableEmail,
  website: nullableWebsite,
  // GST is deliberately optional; if supplied, its format is validated.
  gstNumber: nullableGst,
  panNumber: nullablePan,
  cinNumber: nullableText,
  bankName: nullableText,
  accountHolderName: nullableText,
  accountNumber: z.string().trim().min(4).max(64).nullable().optional(),
  ifscCode: nullableIfsc,
};

const createCompanySchema = z.object(companyProfileFields).superRefine((data, ctx) => {
  if (!data.name && !data.companyName) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["companyName"], message: "companyName is required" });
  }
});

const updateCompanySchema = z.object(companyProfileFields).partial();

function toCompanyData(input: z.infer<typeof updateCompanySchema>) {
  const { companyName, name, ...fields } = input;
  return {
    ...fields,
    ...(companyName !== undefined || name !== undefined
      ? { name: (companyName ?? name)! }
      : {}),
  };
}

function toCreateCompanyData(input: z.infer<typeof createCompanySchema>) {
  const { companyName, name, ...fields } = input;
  return { ...fields, name: (companyName ?? name)! };
}

function serializeCompany<T extends { name: string }>(company: T) {
  return { ...company, companyName: company.name };
}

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
      if (!row.name && !row.companyname) {
        rejectedRows.push({
          rowNumber: index + 1,
          reason: "Missing name",
          row,
        });
        return;
      }

      validRows.push({
        name: row.companyname || row.name,
        legalName: row.legalname || null,
        businessType: row.businesstype || null,
        incorporationDate: row.incorporationdate ? new Date(String(row.incorporationdate)) : null,
        addressLine1: row.addressline1 || null,
        addressLine2: row.addressline2 || null,
        city: row.city || null,
        state: row.state || null,
        pincode: row.pincode || null,
        country: row.country || null,
        phone: row.phone || null,
        email: row.email || null,
        industry: row.industry || null,
        website: row.website || null,
        gstNumber: row.gstnumber || null,
        panNumber: row.pannumber || null,
        cinNumber: row.cinnumber || null,
        bankName: row.bankname || null,
        accountHolderName: row.accountholdername || null,
        accountNumber: row.accountnumber || null,
        ifscCode: row.ifsccode || null,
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
 *               - companyName
 *             properties:
 *               companyName:
 *                 type: string
 *                 example: Acme Pvt Ltd
 *               name:
 *                 type: string
 *                 description: Backward-compatible alias for companyName.
 *               legalName: { type: string, nullable: true }
 *               businessType: { type: string, nullable: true }
 *               incorporationDate: { type: string, format: date, nullable: true }
 *               industry:
 *                 type: string
 *                 nullable: true
 *               addressLine1: { type: string, nullable: true }
 *               addressLine2: { type: string, nullable: true }
 *               city: { type: string, nullable: true }
 *               state: { type: string, nullable: true }
 *               pincode: { type: string, nullable: true }
 *               country: { type: string, nullable: true }
 *               phone: { type: string, nullable: true }
 *               email: { type: string, format: email, nullable: true }
 *               website: { type: string, format: uri, nullable: true }
 *               gstNumber:
 *                 type: string
 *                 nullable: true
 *                 description: Optional GST number.
 *               panNumber: { type: string, nullable: true }
 *               cinNumber: { type: string, nullable: true }
 *               bankName: { type: string, nullable: true }
 *               accountHolderName: { type: string, nullable: true }
 *               accountNumber: { type: string, nullable: true }
 *               ifscCode: { type: string, nullable: true }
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
        ...toCreateCompanyData(input),
        organizationId: user.organizationId,
      },
    });

    return res.status(201).json(serializeCompany(company));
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
 *       - in: query
 *         name: search
 *         description: Search company name, industry, city, country, email, or phone.
 *         schema: { type: string }
 *       - in: query
 *         name: status
 *         description: Filter by company status.
 *         schema: { type: string, enum: [Active, Inactive] }
 *       - in: query
 *         name: industry
 *         description: Filter by industry (case-insensitive exact match).
 *         schema: { type: string }
 *       - in: query
 *         name: country
 *         description: Filter by country (case-insensitive exact match).
 *         schema: { type: string }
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
 *                       companyName: { type: string }
 *                       industry: { type: string, nullable: true }
 *                       status: { type: string, enum: [Active, Inactive] }
 *                       email: { type: string, nullable: true }
 *                       phone: { type: string, nullable: true }
 *                       city: { type: string, nullable: true }
 *                       country: { type: string, nullable: true }
 *                       companySize: { type: string, nullable: true }
 *                       description: { type: string, nullable: true }
 *                       website: { type: string, nullable: true }
 *                       contactCount: { type: integer }
 *                       dealCount: { type: integer }
 *                       createdAt: { type: string, format: date-time }
 *                       updatedAt: { type: string, format: date-time }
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
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(10),
      search: z.string().optional(),
      status: z.enum(["Active", "Inactive"]).optional(),
      industry: z.string().optional(),
      country: z.string().optional(),
    });

    const { page, limit, search, status, industry, country } = schema.parse(req.query);
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId: user.organizationId,
    };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } }, { industry: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } }, { country: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } }, { phone: { contains: search, mode: "insensitive" } },
      ];
    }
    if (status) where.status = status;
    if (industry) where.industry = { equals: industry, mode: "insensitive" };
    if (country) where.country = { equals: country, mode: "insensitive" };

    const [companies, total] = await Promise.all([
      prisma.company.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          legalName: true,
          businessType: true,
          incorporationDate: true,
          industry: true,
          status: true,
          companySize: true,
          description: true,
          city: true,
          state: true,
          country: true,
          phone: true,
          email: true,
          website: true,
          gstNumber: true,
          panNumber: true,
          cinNumber: true,
          createdAt: true,
          updatedAt: true,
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
        ...serializeCompany(company),
        contactCount: company._count.contacts,
        dealCount: company._count.Deal,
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
        legalName: true,
        businessType: true,
        incorporationDate: true,
        industry: true,
        status: true,
        companySize: true,
        description: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        state: true,
        pincode: true,
        country: true,
        phone: true,
        email: true,
        website: true,
        gstNumber: true,
        panNumber: true,
        cinNumber: true,
        bankName: true,
        accountHolderName: true,
        accountNumber: true,
        ifscCode: true,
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
      return res.status(404).json({ success: false, message: "Company not found" });
    }

    return res.json({
      ...serializeCompany(company),
      contactCount: company._count.contacts,
      dealCount: company._count.Deal,
    });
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
 *               companyName: { type: string }
 *               legalName: { type: string, nullable: true }
 *               businessType: { type: string, nullable: true }
 *               incorporationDate: { type: string, format: date, nullable: true }
 *               addressLine1: { type: string, nullable: true }
 *               addressLine2: { type: string, nullable: true }
 *               city: { type: string, nullable: true }
 *               state: { type: string, nullable: true }
 *               pincode: { type: string, nullable: true }
 *               country: { type: string, nullable: true }
 *               phone: { type: string, nullable: true }
 *               email: { type: string, format: email, nullable: true }
 *               website: { type: string, format: uri, nullable: true }
 *               gstNumber: { type: string, nullable: true, description: Optional GST number. }
 *               panNumber: { type: string, nullable: true }
 *               cinNumber: { type: string, nullable: true }
 *               bankName: { type: string, nullable: true }
 *               accountHolderName: { type: string, nullable: true }
 *               accountNumber: { type: string, nullable: true }
 *               ifscCode: { type: string, nullable: true }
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
      data: toCompanyData(input),
    });

    return res.json(serializeCompany(updated));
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
