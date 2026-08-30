import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import {
  resolveOrCreateNode,
  wouldCreateCycle,
  upsertRelationshipEdge,
  deleteRelationshipEdge,
  listRelationships,
  targetNodeTypeFor,
  HIERARCHICAL_RELATIONSHIP_TYPES,
  STAKEHOLDER_RELATIONSHIP_TYPES,
  type RelationshipType,
} from "../services/graph/relationshipHierarchy.service";

export const customerRelationshipsRouter = Router();

const RELATIONSHIP_TYPES = [
  "PARENT_OF",
  "SUBSIDIARY_OF",
  "PARTNER_OF",
  "RELATED_ACCOUNT_OF",
  "DECISION_MAKER_OF",
  "INFLUENCER_OF",
  "BUYING_COMMITTEE_MEMBER_OF",
] as const;

const relationshipBodySchema = z
  .object({
    toId: z.string().min(1),
    relationshipType: z.enum(RELATIONSHIP_TYPES),
    influenceLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
    role: z.string().max(120).optional(),
    strength: z.number().min(0).max(1).optional(),
  })
  .refine(
    (data) =>
      !(STAKEHOLDER_RELATIONSHIP_TYPES as readonly string[]).includes(data.relationshipType) ||
      data.role !== undefined ||
      data.influenceLevel !== undefined,
    {
      message: "role or influenceLevel is required for stakeholder relationship types",
      path: ["role"],
    }
  );

const deleteBodySchema = z.object({
  toId: z.string().min(1),
  relationshipType: z.enum(RELATIONSHIP_TYPES),
});

/**
 * @openapi
 * /api/customers/{id}/relationships:
 *   get:
 *     tags: [Customer Relationships]
 *     summary: List relationship-hierarchy edges for a company
 *     description: Returns parent/subsidiary/partner/related-account and stakeholder (decision maker/influencer/buying committee) relationships touching the given company.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Company ID
 *     responses:
 *       200:
 *         description: List of relationship edges
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 relationships:
 *                   type: array
 *                   items:
 *                     $ref: "#/components/schemas/RelationshipEdge"
 *       404:
 *         description: Company not found
 *       401:
 *         description: Missing or invalid authentication token
 *
 *   post:
 *     tags: [Customer Relationships]
 *     summary: Create or update a relationship (idempotent upsert)
 *     description: >
 *       Creates a relationship edge from the given company to another company or contact.
 *       PARENT_OF/SUBSIDIARY_OF/PARTNER_OF/RELATED_ACCOUNT_OF target another Company;
 *       DECISION_MAKER_OF/INFLUENCER_OF/BUYING_COMMITTEE_MEMBER_OF target a Contact.
 *       Repeat calls with the same (from, to, relationshipType) update the existing edge
 *       rather than creating a duplicate. PARENT_OF/SUBSIDIARY_OF are rejected if they
 *       would introduce a cycle.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Company ID (source of the relationship)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [toId, relationshipType]
 *             properties:
 *               toId:
 *                 type: string
 *                 description: Target Company ID or Contact ID, depending on relationshipType
 *               relationshipType:
 *                 type: string
 *                 enum: [PARENT_OF, SUBSIDIARY_OF, PARTNER_OF, RELATED_ACCOUNT_OF, DECISION_MAKER_OF, INFLUENCER_OF, BUYING_COMMITTEE_MEMBER_OF]
 *               influenceLevel:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH, CRITICAL]
 *               role:
 *                 type: string
 *               strength:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 1
 *     responses:
 *       201:
 *         description: Relationship created or updated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 relationship:
 *                   $ref: "#/components/schemas/RelationshipEdge"
 *       400:
 *         description: Validation error
 *       404:
 *         description: Source or target record not found
 *       409:
 *         description: Relationship would create a cycle
 *       401:
 *         description: Missing or invalid authentication token
 *
 *   delete:
 *     tags: [Customer Relationships]
 *     summary: Remove a relationship (idempotent)
 *     description: Deletes a relationship edge. Deleting an already-deleted or nonexistent relationship succeeds silently.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Company ID (source of the relationship)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [toId, relationshipType]
 *             properties:
 *               toId:
 *                 type: string
 *               relationshipType:
 *                 type: string
 *                 enum: [PARENT_OF, SUBSIDIARY_OF, PARTNER_OF, RELATED_ACCOUNT_OF, DECISION_MAKER_OF, INFLUENCER_OF, BUYING_COMMITTEE_MEMBER_OF]
 *     responses:
 *       200:
 *         description: Relationship deleted (or was already absent)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 deleted:
 *                   type: boolean
 *       400:
 *         description: Validation error
 *       404:
 *         description: Source company not found
 *       401:
 *         description: Missing or invalid authentication token
 *
 * components:
 *   schemas:
 *     RelationshipEdge:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *         fromNodeId:
 *           type: string
 *         toNodeId:
 *           type: string
 *         relationshipType:
 *           type: string
 *           enum: [PARENT_OF, SUBSIDIARY_OF, PARTNER_OF, RELATED_ACCOUNT_OF, DECISION_MAKER_OF, INFLUENCER_OF, BUYING_COMMITTEE_MEMBER_OF]
 *         influenceLevel:
 *           type: string
 *           nullable: true
 *           enum: [LOW, MEDIUM, HIGH, CRITICAL]
 *         role:
 *           type: string
 *           nullable: true
 *         strength:
 *           type: number
 *         source:
 *           type: string
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 */
customerRelationshipsRouter.get("/:id/relationships", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    const company = await prisma.company.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!company) {
      return next(AppError.notFound("Company not found."));
    }

    const companyNode = await prisma.customerGraphNode.findFirst({
      where: { organizationId, nodeType: "COMPANY", refId: id },
      select: { id: true },
    });

    if (!companyNode) {
      return res.status(200).json({ relationships: [] });
    }

    const relationships = await listRelationships(organizationId, companyNode.id);

    return res.status(200).json({ relationships });
  } catch (err) {
    return next(err);
  }
});

customerRelationshipsRouter.post("/:id/relationships", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;
    const body = relationshipBodySchema.parse(req.body);
    const relationshipType = body.relationshipType as RelationshipType;

    if (body.toId === id) {
      return next(AppError.badRequest("Cannot relate a company to itself."));
    }

    const company = await prisma.company.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!company) {
      return next(AppError.notFound("Source company not found."));
    }

    const fromNode = await resolveOrCreateNode(organizationId, "COMPANY", id);
    if (!fromNode) {
      return next(AppError.notFound("Source company not found."));
    }

    const targetType = targetNodeTypeFor(relationshipType);
    const toNode = await resolveOrCreateNode(organizationId, targetType, body.toId);
    if (!toNode) {
      return next(
        AppError.notFound(
          targetType === "COMPANY"
            ? "Target company not found."
            : "Target contact not found."
        )
      );
    }

    if ((HIERARCHICAL_RELATIONSHIP_TYPES as readonly string[]).includes(relationshipType)) {
      const cyclic = await wouldCreateCycle(organizationId, fromNode.id, toNode.id);
      if (cyclic) {
        return next(AppError.conflict("This relationship would create a cyclic hierarchy."));
      }
    }

    const edge = await upsertRelationshipEdge({
      organizationId,
      fromNodeId: fromNode.id,
      toNodeId: toNode.id,
      relationshipType,
      influenceLevel: body.influenceLevel,
      role: body.role,
      strength: body.strength,
    });

    return res.status(201).json({ relationship: edge });
  } catch (err) {
    return next(err);
  }
});

customerRelationshipsRouter.delete("/:id/relationships", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;
    const body = deleteBodySchema.parse(req.body);
    const relationshipType = body.relationshipType as RelationshipType;

    const company = await prisma.company.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!company) {
      return next(AppError.notFound("Source company not found."));
    }

    const targetType = targetNodeTypeFor(relationshipType);

    const fromNode = await prisma.customerGraphNode.findFirst({
      where: { organizationId, nodeType: "COMPANY", refId: id },
      select: { id: true },
    });
    const toNode = await prisma.customerGraphNode.findFirst({
      where: { organizationId, nodeType: targetType, refId: body.toId },
      select: { id: true },
    });

    if (!fromNode || !toNode) {
      return res.status(200).json({ deleted: false });
    }

    const result = await deleteRelationshipEdge({
      organizationId,
      fromNodeId: fromNode.id,
      toNodeId: toNode.id,
      relationshipType,
    });

    return res.status(200).json({ deleted: result.deletedCount > 0 });
  } catch (err) {
    return next(err);
  }
});