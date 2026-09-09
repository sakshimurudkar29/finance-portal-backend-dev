import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { customerService } from "../services/customerService";
import { customerHealthService } from "../services/customerScoring/customerHealthService";
import { customerEnrichmentService } from "../services/customerEnrichment/customerEnrichmentService";
import { customerSearchService } from "../services/customerSearch/customerSearchService";
import {
  resolveCustomerIdentity,
  preflightCustomerIdentity,
} from "../services/customerResolutionService";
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
  doNotContact: z.boolean().optional(),
  preferredChannel: z.string().optional().nullable(),
  language: z.string().max(35).optional().nullable(),
  timezone: z.string().max(64).optional().nullable(),
  consentStatus: z.string().optional().nullable(),
  importantDates: z.record(z.any()).optional().nullable(),
  team: z.string().optional().nullable(),
  accountPlan: z.string().optional().nullable(),
  preferences: z.record(z.any()).optional().nullable(),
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
  doNotContact: z.boolean().optional(),
  preferredChannel: z.string().optional().nullable(),
  language: z.string().max(35).optional().nullable(),
  timezone: z.string().max(64).optional().nullable(),
  consentStatus: z.string().optional().nullable(),
  importantDates: z.record(z.any()).optional().nullable(),
  team: z.string().optional().nullable(),
  accountPlan: z.string().optional().nullable(),
  preferences: z.record(z.any()).optional().nullable(),
  metadata: z.record(z.any()).optional().nullable(),
});

const enrichmentRefreshSchema = z.object({
  provider: z.string().optional(),
  force: z.boolean().optional(),
  fields: z.array(z.string()).optional(),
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

const preflightCustomerSchema = z.object({
  email: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  externalId: z.string().optional().nullable(),
  externalSystem: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  companyId: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  name: z.string().optional().nullable(),
});

const mergeCustomerSchema = z.object({
  survivorId: z.string().optional(),
  loserIds: z.array(z.string().min(1)).min(1, "At least one loser customer ID is required"),
  fieldOverrides: z.object({
    name: z.string().min(1).optional(),
    email: z.string().email().optional().nullable(),
    phone: z.string().optional().nullable(),
    externalId: z.string().optional().nullable(),
    externalSystem: z.string().optional().nullable(),
    canonicalType: z.nativeEnum(CustomerCanonicalType).optional(),
    lifecycleState: z.nativeEnum(CustomerLifecycleState).optional(),
    ownerId: z.string().optional().nullable(),
    companyId: z.string().optional().nullable(),
    contactId: z.string().optional().nullable(),
    leadId: z.string().optional().nullable(),
    doNotContact: z.boolean().optional(),
    preferredChannel: z.string().optional().nullable(),
    language: z.string().optional().nullable(),
    timezone: z.string().optional().nullable(),
    consentStatus: z.string().optional().nullable(),
    importantDates: z.record(z.any()).optional().nullable(),
    team: z.string().optional().nullable(),
    accountPlan: z.string().optional().nullable(),
    preferences: z.record(z.any()).optional().nullable(),
    metadata: z.record(z.any()).optional().nullable(),
  }).optional(),
});

const updateCustomerPreferencesSchema = z.object({
  language: z.string().max(35).optional().nullable(),
  timezone: z.string().max(64).optional().nullable(),
  preferredChannel: z.string().optional().nullable(),
  consentStatus: z.string().optional().nullable(),
  doNotContact: z.boolean().optional(),
  importantDates: z.record(z.any()).optional().nullable(),
  preferences: z.record(z.any()).optional().nullable(),
});

const updateCustomerOwnershipSchema = z.object({
  ownerId: z.string().optional().nullable(),
  team: z.string().optional().nullable(),
  accountPlan: z.string().optional().nullable(),
});

const updateScoringConfigSchema = z.object({
  modelVersion: z.string().optional(),
  isActive: z.boolean().optional(),
  healthWeights: z.record(z.number().min(0)).optional(),
  decayLambdas: z.record(z.number().min(0)).optional(),
  thresholds: z.object({
    trendWindowDays: z.number().int().positive().optional(),
    trendDeltaThreshold: z.number().positive().optional(),
    tiers: z.object({
      excellent: z.number().min(0).max(100).optional(),
      good: z.number().min(0).max(100).optional(),
      atRisk: z.number().min(0).max(100).optional(),
    }).optional(),
  }).optional(),
});

const scoringQuerySchema = z.object({
  asOf: z.string().optional(),
  persist: z.enum(["true", "false"]).optional(),
  modelVersion: z.string().optional(),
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
 * /api/customers/preflight:
 *   post:
 *     tags: [Customer]
 *     summary: Preflight check before Customer/Contact/Company creation or conversion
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
 *               name:
 *                 type: string
 *     responses:
 *       200:
 *         description: Preflight action decision (allow_create, link_existing, merge_required)
 */
customerRouter.post("/preflight", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = preflightCustomerSchema.parse(req.body);
    const result = await preflightCustomerIdentity(user.organizationId, input);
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
 * /api/customers/{id}/merge:
 *   post:
 *     tags: [Customer]
 *     summary: Merge duplicate customer records into a surviving customer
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
 *             required: [loserIds]
 *             properties:
 *               loserIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               fieldOverrides:
 *                 type: object
 *     responses:
 *       200:
 *         description: Merged customer and audit record
 *       400:
 *         description: Self-merge or invalid input
 *       404:
 *         description: Survivor or loser not found
 */
customerRouter.post("/:id/merge", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const body = mergeCustomerSchema.parse(req.body);
    const result = await customerService.mergeCustomers(user.organizationId, user.userId, {
      ...body,
      survivorId: id,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

customerRouter.post("/merge", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const body = mergeCustomerSchema.parse(req.body);
    if (!body.survivorId) {
      return next(AppError.badRequest("survivorId is required when posting to /merge"));
    }

    const result = await customerService.mergeCustomers(user.organizationId, user.userId, {
      ...body,
      survivorId: body.survivorId,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/merge-audit:
 *   get:
 *     tags: [Customer]
 *     summary: Get merge audit history for a customer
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
 *         description: List of merge audit records
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/merge-audit", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const result = await customerService.getMergeAudits(user.organizationId, id);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/preferences:
 *   get:
 *     tags: [Customer]
 *     summary: Get normalized customer preferences and consent status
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
 *         description: Customer preferences DTO
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/preferences", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const result = await customerService.getCustomerPreferences(user.organizationId, id);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/preferences:
 *   patch:
 *     tags: [Customer]
 *     summary: Update customer preferences and consent status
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
 *               language:
 *                 type: string
 *               timezone:
 *                 type: string
 *               preferredChannel:
 *                 type: string
 *               consentStatus:
 *                 type: string
 *               doNotContact:
 *                 type: boolean
 *               importantDates:
 *                 type: object
 *               preferences:
 *                 type: object
 *     responses:
 *       200:
 *         description: Updated preferences DTO
 *       400:
 *         description: Invalid preference format
 *       404:
 *         description: Customer not found
 */
customerRouter.patch("/:id/preferences", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const input = updateCustomerPreferencesSchema.parse(req.body);
    const result = await customerService.updateCustomerPreferences(user.organizationId, id, input);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/ownership:
 *   patch:
 *     tags: [Customer]
 *     summary: Update customer owner, team, and account plan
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
 *               ownerId:
 *                 type: string
 *               team:
 *                 type: string
 *               accountPlan:
 *                 type: string
 *     responses:
 *       200:
 *         description: Updated customer DTO
 *       400:
 *         description: Invalid owner
 *       404:
 *         description: Customer not found
 */
customerRouter.patch("/:id/ownership", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const input = updateCustomerOwnershipSchema.parse(req.body);
    const result = await customerService.updateCustomerOwnership(user.organizationId, id, input);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// ==========================================
// Customer Health & Engagement Scoring Routes
// ==========================================

/**
 * @openapi
 * /api/customers/scoring/config:
 *   get:
 *     tags: [Customer Scoring]
 *     summary: Get scoring model configuration and weights for organization
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: modelVersion
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Current active scoring configuration
 */
customerRouter.get("/scoring/config", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }
    const modelVersion = req.query.modelVersion ? String(req.query.modelVersion) : undefined;
    const config = await customerHealthService.getScoringConfig(user.organizationId, modelVersion);
    return res.json(config);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/scoring/config:
 *   put:
 *     tags: [Customer Scoring]
 *     summary: Update scoring weights, decay lambdas, and thresholds
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Updated scoring configuration
 *       400:
 *         description: Invalid weights or decay parameters
 */
customerRouter.put("/scoring/config", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }
    const input = updateScoringConfigSchema.parse(req.body);
    const updated = await customerHealthService.updateScoringConfig(user.organizationId, input);
    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/health:
 *   get:
 *     tags: [Customer Scoring]
 *     summary: Calculate explainable Customer Health Score
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: asOf
 *         schema:
 *           type: string
 *       - in: query
 *         name: persist
 *         schema:
 *           type: string
 *           enum: [true, false]
 *       - in: query
 *         name: modelVersion
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Explainable health score with factor breakdowns and evidence references
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/health", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }
    const { id } = req.params;
    const query = scoringQuerySchema.parse(req.query);

    const asOfDate = query.asOf ? new Date(query.asOf) : undefined;
    const now = asOfDate && !isNaN(asOfDate.getTime()) ? asOfDate : undefined;
    const persistSnapshot = query.persist ? query.persist === "true" : undefined;

    const result = await customerHealthService.calculateCustomerHealth(user.organizationId, id, {
      now,
      persistSnapshot,
      modelVersion: query.modelVersion,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/health/calculate:
 *   post:
 *     tags: [Customer Scoring]
 *     summary: Force recalculation of health score and persist a historical snapshot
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
 *         description: Recalculated score with new persisted snapshot ID
 *       404:
 *         description: Customer not found
 */
customerRouter.post("/:id/health/calculate", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }
    const { id } = req.params;
    const result = await customerHealthService.calculateCustomerHealth(user.organizationId, id, {
      persistSnapshot: true,
      forceRecalculate: true,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/engagement:
 *   get:
 *     tags: [Customer Scoring]
 *     summary: Get relationship and engagement score with channel recency decay
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: asOf
 *         schema:
 *           type: string
 *       - in: query
 *         name: modelVersion
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Engagement score with channel decay breakdown and activity contributions
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/engagement", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }
    const { id } = req.params;
    const query = scoringQuerySchema.parse(req.query);

    const asOfDate = query.asOf ? new Date(query.asOf) : undefined;
    const now = asOfDate && !isNaN(asOfDate.getTime()) ? asOfDate : undefined;

    const result = await customerHealthService.calculateCustomerEngagement(user.organizationId, id, {
      now,
      modelVersion: query.modelVersion,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/health/history:
 *   get:
 *     tags: [Customer Scoring]
 *     summary: Get paginated historical score snapshots for customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: Historical snapshots list with trend and factors
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/health/history", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }
    const { id } = req.params;
    const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit))) : 20;
    const offset = req.query.offset ? Math.max(0, Number(req.query.offset)) : 0;
    const result = await customerHealthService.getScoreHistory(user.organizationId, id, limit, offset);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/engagement/history:
 *   get:
 *     tags: [Customer Scoring]
 *     summary: Get paginated historical engagement score snapshots for customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: Historical snapshots list with engagement scores
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/engagement/history", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }
    const { id } = req.params;
    const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit))) : 20;
    const offset = req.query.offset ? Math.max(0, Number(req.query.offset)) : 0;
    const result = await customerHealthService.getScoreHistory(user.organizationId, id, limit, offset);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/enrichment/refresh:
 *   post:
 *     tags: [Customer Enrichment]
 *     summary: Refresh enrichment for a customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               provider:
 *                 type: string
 *                 description: Optional provider identifier
 *               force:
 *                 type: boolean
 *                 description: If true, re-fetches even fresh fields
 *               fields:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Explicit list of fields to refresh
 *     responses:
 *       200:
 *         description: Refresh outcome including updated fields, user overrides skipped, and field details
 *       400:
 *         description: Bad request or validation error
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Customer not found
 *       502:
 *         description: Enrichment provider failure
 *       504:
 *         description: Enrichment provider timeout
 */
customerRouter.post("/:id/enrichment/refresh", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const body = enrichmentRefreshSchema.parse(req.body || {});
    const result = await customerEnrichmentService.refreshCustomerEnrichment(
      user.organizationId,
      id,
      body
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/enrichment-status:
 *   get:
 *     tags: [Customer Enrichment]
 *     summary: Get enrichment freshness and provenance status for a customer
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
 *         description: Enrichment freshness details per field and overall summary
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/enrichment-status", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const result = await customerEnrichmentService.getCustomerEnrichmentStatus(
      user.organizationId,
      id
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/customers/{id}/enrichment/status:
 *   get:
 *     tags: [Customer Enrichment]
 *     summary: Alias for enrichment-status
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
 *         description: Enrichment freshness details per field and overall summary
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Customer not found
 */
customerRouter.get("/:id/enrichment/status", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const result = await customerEnrichmentService.getCustomerEnrichmentStatus(
      user.organizationId,
      id
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

const searchCustomersQuerySchema = z.object({
  q: z.string().optional().default(""),
  types: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z.string().optional(),
});

/**
 * @openapi
 * /api/customers/search:
 *   get:
 *     tags: [Customer]
 *     summary: Universal customer search across canonical data, CRM records, and communications
 *     description: Provides tenant-safe, ranked, paginated search across customers, companies, contacts, deals, timeline events, and communication metadata with exact identifier matching, fuzzy matching, and highlighted match fields.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Search query keyword or identifier (max 200 chars)
 *       - in: query
 *         name: types
 *         schema:
 *           type: string
 *         description: Comma-separated list of scopes (customer, company, contact, deal, timeline, communication)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 20
 *         description: Maximum number of results to return
 *       - in: query
 *         name: cursor
 *         schema:
 *           type: string
 *         description: Base64 pagination cursor from previous response
 *     responses:
 *       200:
 *         description: Ranked, paginated search results
 *       400:
 *         description: Validation error or invalid cursor
 *       401:
 *         description: Missing or invalid authentication token
 *       403:
 *         description: Organization context required
 */
customerRouter.get("/search", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    if (!user.organizationId) {
      return next(AppError.forbidden("This action requires an organisation context."));
    }

    const parsed = searchCustomersQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return next(AppError.badRequest("Invalid search parameters", parsed.error.format()));
    }

    const { q, types, limit, cursor } = parsed.data;
    const response = await customerSearchService.search(user.organizationId, {
      q,
      types: types ? types.split(",").map((s) => s.trim()) : undefined,
      limit,
      cursor,
    });

    return res.json(response);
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
    const updated = await customerService.updateCustomer(user.organizationId, id, input, user.userId);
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

