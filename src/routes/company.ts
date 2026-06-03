  


import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const companyRouter = Router();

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
 *     responses:               
 *       200:
 *         description: Company list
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
      prisma.company.findMany({ where, skip, take: limit }),
      prisma.company.count({ where }),
    ]);

    return res.json({
      data: companies,
      pagination: { page, limit, total },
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
    });

    return res.json(contacts);
  } catch (err) {
    return next(err);
  }
});