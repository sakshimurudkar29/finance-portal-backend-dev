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