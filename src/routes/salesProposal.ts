import { Router } from "express";
import { AppError } from "../shared/error";
import { canReadActivity, canCreateActivity } from "../services/permissionService";
import {
  createProposalSchema,
  approveProposalSchema,
  rejectProposalSchema,
  applyProposalSchema,
  proposalFilterSchema,
  crmApprovalRuleSchema,
} from "../validators/salesProposal.validator";
import { CrmUpdateProposalService } from "../services/sales/crmUpdateProposal.service";

export const salesProposalRouter = Router();

/**
 * @openapi
 * /api/sales/proposals:
 *   post:
 *     tags: [Sales CRM Proposals]
 *     summary: Propose a CRM update with automated risk scoring and approval requirements
 *     description: Creates an auditable proposal for a field update on a CRM entity. If the field is evaluated as low-risk and meets confidence thresholds, it may be auto-applied; otherwise, it requires explicit approval.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [targetEntityType, targetEntityId, field, proposedValue, rationale]
 *             properties:
 *               targetEntityType:
 *                 type: string
 *                 enum: [CUSTOMER, DEAL, CONTACT, COMPANY, LEAD]
 *               targetEntityId:
 *                 type: string
 *               field:
 *                 type: string
 *               currentValue:
 *                 type: object
 *               proposedValue:
 *                 type: object
 *               confidence:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 1
 *               rationale:
 *                 type: string
 *               evidenceIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               triggeringSignal:
 *                 type: string
 *               source:
 *                 type: string
 *               riskCategory:
 *                 type: string
 *                 enum: [FINANCIAL, STAGE_CHANGE, OWNERSHIP, LIFECYCLE, SENSITIVE_DATA, METADATA]
 *     responses:
 *       201:
 *         description: Proposal created successfully.
 *       400:
 *         description: Invalid proposal payload.
 */
salesProposalRouter.post("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to propose CRM updates."));
    }

    const organizationId = user.organizationId!;
    const body = createProposalSchema.parse(req.body);
    const proposal = await CrmUpdateProposalService.createProposal(organizationId, body, user.userId);

    res.status(201).json({
      success: true,
      proposal,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals:
 *   get:
 *     tags: [Sales CRM Proposals]
 *     summary: List CRM update proposals
 *     description: Returns paginated proposals filtered by status, risk level, or entity.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: targetEntityType
 *         schema:
 *           type: string
 *       - in: query
 *         name: targetEntityId
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, APPROVED, REJECTED, APPLIED, CANCELLED]
 *       - in: query
 *         name: riskLevel
 *         schema:
 *           type: string
 *           enum: [LOW, MEDIUM, HIGH]
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: Paginated proposal list.
 */
salesProposalRouter.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view CRM proposals."));
    }

    const organizationId = user.organizationId!;
    const filter = proposalFilterSchema.parse(req.query);
    const result = await CrmUpdateProposalService.listProposals(organizationId, filter);

    res.json({
      success: true,
      items: result.items,
      total: result.total,
      limit: filter.limit,
      offset: filter.offset,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals/rules:
 *   get:
 *     tags: [Sales CRM Proposals]
 *     summary: List custom approval rules
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Custom approval rules list.
 */
salesProposalRouter.get("/rules", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const rules = await CrmUpdateProposalService.listApprovalRules(organizationId);
    res.json({ success: true, rules });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals/rules:
 *   post:
 *     tags: [Sales CRM Proposals]
 *     summary: Configure or override CRM approval rule
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [targetEntityType, fieldName, riskLevel, approvalRequirement]
 *             properties:
 *               targetEntityType:
 *                 type: string
 *               fieldName:
 *                 type: string
 *               riskLevel:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH]
 *               approvalRequirement:
 *                 type: string
 *                 enum: [AUTO_APPLY, REQUIRES_APPROVAL, BLOCKED]
 *               minConfidenceAutoApply:
 *                 type: number
 *               isActive:
 *                 type: boolean
 *               description:
 *                 type: string
 *     responses:
 *       200:
 *         description: Rule updated successfully.
 */
salesProposalRouter.post("/rules", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const body = crmApprovalRuleSchema.parse(req.body);
    const rule = await CrmUpdateProposalService.upsertApprovalRule(organizationId, body);
    res.json({ success: true, rule });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals/{id}:
 *   get:
 *     tags: [Sales CRM Proposals]
 *     summary: Get proposal detail by ID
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
 *         description: Proposal details.
 *       404:
 *         description: Proposal not found.
 */
salesProposalRouter.get("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const proposal = await CrmUpdateProposalService.getProposalById(req.params.id, organizationId);
    if (!proposal) {
      return next(AppError.notFound("Proposal not found."));
    }
    res.json({ success: true, proposal });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals/{id}/approve:
 *   post:
 *     tags: [Sales CRM Proposals]
 *     summary: Approve a pending CRM proposal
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
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Proposal approved.
 *       403:
 *         description: User lacks approval authority.
 */
salesProposalRouter.post("/:id/approve", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const body = approveProposalSchema.parse(req.body || {});
    const proposal = await CrmUpdateProposalService.approveProposal(
      req.params.id,
      organizationId,
      { id: user.userId, role: user.role },
      body.notes
    );
    res.json({ success: true, proposal });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals/{id}/reject:
 *   post:
 *     tags: [Sales CRM Proposals]
 *     summary: Reject a pending CRM proposal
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
 *             required: [reason]
 *             properties:
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Proposal rejected.
 */
salesProposalRouter.post("/:id/reject", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const body = rejectProposalSchema.parse(req.body);
    const proposal = await CrmUpdateProposalService.rejectProposal(
      req.params.id,
      organizationId,
      { id: user.userId, role: user.role },
      body.reason
    );
    res.json({ success: true, proposal });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals/{id}/apply:
 *   post:
 *     tags: [Sales CRM Proposals]
 *     summary: Apply an approved CRM proposal to the target entity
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
 *               force:
 *                 type: boolean
 *                 description: Explicit override for low-risk proposals. Cannot bypass mandatory approval for MEDIUM/HIGH risk or approval-required proposals.
 *     responses:
 *       200:
 *         description: Proposal applied and CRM updated.
 *       400:
 *         description: Proposal cannot be applied due to missing approval, rejection, or already applied state.
 *       403:
 *         description: Forbidden if user lacks approval/apply permissions.
 */
salesProposalRouter.post("/:id/apply", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const body = applyProposalSchema.parse(req.body || {});
    const proposal = await CrmUpdateProposalService.applyProposal(
      req.params.id,
      organizationId,
      { id: user.userId, role: user.role },
      body.force
    );
    res.json({ success: true, proposal });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/proposals/{id}/cancel:
 *   post:
 *     tags: [Sales CRM Proposals]
 *     summary: Cancel a pending proposal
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
 *         description: Proposal cancelled.
 */
salesProposalRouter.post("/:id/cancel", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const proposal = await CrmUpdateProposalService.cancelProposal(
      req.params.id,
      organizationId,
      { id: user.userId }
    );
    res.json({ success: true, proposal });
  } catch (err) {
    next(err);
  }
});
