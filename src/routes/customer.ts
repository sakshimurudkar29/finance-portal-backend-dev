import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { customerService } from "../services/customerService";
import { resolveCustomerIdentity } from "../services/customerResolutionService";
import { AppError } from "../shared/error";
import {
  CustomerCanonicalType,
  CustomerLifecycleState,
} from "../types/customer";

export const customerRouter = Router();

// =====================
// Validation Schemas
// =====================

const createCustomerSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email format").optional().nullable(),
  phone: z.string().optional().nullable(),
  externalId: z.string().optional().nullable(),
  externalSystem: z.string().optional().nullable(),
  canonicalType: z.nativeEnum(CustomerCanonicalType).optional(),
  ownerId: z.string().optional().nullable(),
  lifecycleState: z.nativeEnum(CustomerLifecycleState).optional(),
  companyId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  metadata: z.record(z.any()).optional().nullable(),
});

const updateCustomerSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email("Invalid email format").optional().nullable(),
  phone: z.string().optional().nullable(),
  externalId: z.string().optional().nullable(),
  externalSystem: z.string().optional().nullable(),
  canonicalType: z.nativeEnum(CustomerCanonicalType).optional(),
  ownerId: z.string().optional().nullable(),
  lifecycleState: z.nativeEnum(CustomerLifecycleState).optional(),
  companyId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  metadata: z.record(z.any()).optional().nullable(),
});

const listCustomerSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  lifecycleState: z.nativeEnum(CustomerLifecycleState).optional(),
  canonicalType: z.nativeEnum(CustomerCanonicalType).optional(),
  ownerId: z.string().optional(),
});

const resolveCustomerSchema = z.object({
  email: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  externalId: z.string().optional().nullable(),
  externalSystem: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  name: z.string().optional().nullable(),
});

const convertLeadSchema = z.object({
  leadId: z.string().min(1, "leadId is required"),
  companyId: z.string().optional().nullable(),
  ownerId: z.string().optional().nullable(),
  createDeal: z.boolean().optional().default(false),
  dealName: z.string().optional().nullable(),
  dealAmount: z.number().optional().nullable(),
});

const convertCompanySchema = z.object({
  companyId: z.string().min(1, "companyId is required"),
  ownerId: z.string().optional().nullable(),
  lifecycleState: z.nativeEnum(CustomerLifecycleState).optional(),
  canonicalType: z.nativeEnum(CustomerCanonicalType).optional(),
});

// =====================
// Endpoints
// =====================

/**
 * @openapi
 * /api/customers:
 *   get:
 *     tags: [Customer]
 *     summary: List canonical customers
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: lifecycleState
 *         schema:
 *           type: string
 *           enum: [PROSPECT, LEAD, QUALIFIED, ACTIVE, CHURNED, INACTIVE]
 *       - in: query
 *         name: canonicalType
 *         schema:
 *           type: string
 *           enum: [INDIVIDUAL, ORGANIZATION, ACCOUNT, CONTACT]
 *       - in: query
 *         name: ownerId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Paginated list of canonical customers
 */
customerRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const query = listCustomerSchema.parse(req.query);
    const result = await customerService.listCustomers(user.organizationId, query);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers:
 *   post:
 *     tags: [Customer]
 *     summary: Create a canonical customer
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *               phone:
 *                 type: string
 *               externalId:
 *                 type: string
 *               externalSystem:
 *                 type: string
 *               canonicalType:
 *                 type: string
 *                 enum: [INDIVIDUAL, ORGANIZATION, ACCOUNT, CONTACT]
 *               ownerId:
 *                 type: string
 *               lifecycleState:
 *                 type: string
 *                 enum: [PROSPECT, LEAD, QUALIFIED, ACTIVE, CHURNED, INACTIVE]
 *               companyId:
 *                 type: string
 *               contactId:
 *                 type: string
 *               leadId:
 *                 type: string
 *               metadata:
 *                 type: object
 *     responses:
 *       201:
 *         description: Customer created
 *       409:
 *         description: Customer duplicate conflict
 */
customerRouter.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = createCustomerSchema.parse(req.body);
    const customer = await customerService.createCustomer(user.organizationId, input);
    return res.status(201).json(customer);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/resolve:
 *   post:
 *     tags: [Customer]
 *     summary: Resolve an identity payload against canonical customer records
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *               phone:
 *                 type: string
 *               externalId:
 *                 type: string
 *               externalSystem:
 *                 type: string
 *               contactId:
 *                 type: string
 *               companyId:
 *                 type: string
 *               leadId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Resolution result with confidence score and metadata
 */
customerRouter.post("/resolve", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = resolveCustomerSchema.parse(req.body);
    const result = await resolveCustomerIdentity(user.organizationId, input);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/convert-lead:
 *   post:
 *     tags: [Customer]
 *     summary: Convert a Lead to Contact & Canonical Customer
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [leadId]
 *             properties:
 *               leadId:
 *                 type: string
 *               companyId:
 *                 type: string
 *               ownerId:
 *                 type: string
 *               createDeal:
 *                 type: boolean
 *               dealName:
 *                 type: string
 *               dealAmount:
 *                 type: number
 *     responses:
 *       200:
 *         description: Lead converted successfully
 */
customerRouter.post("/convert-lead", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = convertLeadSchema.parse(req.body);
    const result = await customerService.convertLeadToContact(
      user.organizationId,
      user.userId,
      input
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// Alias for convert-lead to support /convert/lead convention
customerRouter.post("/convert/lead", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = convertLeadSchema.parse(req.body);
    const result = await customerService.convertLeadToContact(
      user.organizationId,
      user.userId,
      input
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/convert-company:
 *   post:
 *     tags: [Customer]
 *     summary: Convert a Company to a Canonical Customer
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [companyId]
 *             properties:
 *               companyId:
 *                 type: string
 *               ownerId:
 *                 type: string
 *               lifecycleState:
 *                 type: string
 *               canonicalType:
 *                 type: string
 *     responses:
 *       200:
 *         description: Company converted successfully
 */
customerRouter.post("/convert-company", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = convertCompanySchema.parse(req.body);
    const result = await customerService.convertCompanyToCustomer(
      user.organizationId,
      user.userId,
      input
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// Alias for convert-company to support /convert/company convention
customerRouter.post("/convert/company", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = convertCompanySchema.parse(req.body);
    const result = await customerService.convertCompanyToCustomer(
      user.organizationId,
      user.userId,
      input
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}:
 *   get:
 *     tags: [Customer]
 *     summary: Get single canonical customer by ID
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
 *         description: Customer details
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const customer = await customerService.getCustomerById(user.organizationId, id);
    return res.json(customer);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}:
 *   patch:
 *     tags: [Customer]
 *     summary: Update canonical customer by ID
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
 *               email:
 *                 type: string
 *               phone:
 *                 type: string
 *               externalId:
 *                 type: string
 *               externalSystem:
 *                 type: string
 *               canonicalType:
 *                 type: string
 *               ownerId:
 *                 type: string
 *               lifecycleState:
 *                 type: string
 *     responses:
 *       200:
 *         description: Customer updated
 *       404:
 *         description: Customer not found
 *       409:
 *         description: Identifier conflict
 */
customerRouter.patch("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const input = updateCustomerSchema.parse(req.body);
    const updated = await customerService.updateCustomer(user.organizationId, id, input);
    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}:
 *   delete:
 *     tags: [Customer]
 *     summary: Delete canonical customer by ID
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
 *         description: Customer deleted
 *       404:
 *         description: Customer not found
 */
customerRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const result = await customerService.deleteCustomer(user.organizationId, id);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

