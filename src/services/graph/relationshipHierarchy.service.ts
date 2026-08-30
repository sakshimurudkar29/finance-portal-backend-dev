import { prisma } from "../../lib/prisma";

export const HIERARCHICAL_RELATIONSHIP_TYPES = ["PARENT_OF", "SUBSIDIARY_OF"] as const;

export const COMPANY_TARGET_RELATIONSHIP_TYPES = [
  "PARENT_OF",
  "SUBSIDIARY_OF",
  "PARTNER_OF",
  "RELATED_ACCOUNT_OF",
] as const;

export const STAKEHOLDER_RELATIONSHIP_TYPES = [
  "DECISION_MAKER_OF",
  "INFLUENCER_OF",
  "BUYING_COMMITTEE_MEMBER_OF",
] as const;

export type RelationshipType =
  | (typeof COMPANY_TARGET_RELATIONSHIP_TYPES)[number]
  | (typeof STAKEHOLDER_RELATIONSHIP_TYPES)[number];

export type InfluenceLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface RelationshipEdgeDTO {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relationshipType: string;
  influenceLevel: string | null;
  role: string | null;
  strength: number;
  source: string;
  createdAt: Date;
  updatedAt: Date;
}

function toEdgeDTO(edge: {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relationshipType: string;
  influenceLevel: string | null;
  role: string | null;
  strength: number;
  source: string;
  createdAt: Date;
  updatedAt: Date;
}): RelationshipEdgeDTO {
  return {
    id: edge.id,
    fromNodeId: edge.fromNodeId,
    toNodeId: edge.toNodeId,
    relationshipType: edge.relationshipType,
    influenceLevel: edge.influenceLevel,
    role: edge.role,
    strength: edge.strength,
    source: edge.source,
    createdAt: edge.createdAt,
    updatedAt: edge.updatedAt,
  };
}

export function targetNodeTypeFor(relationshipType: RelationshipType): "COMPANY" | "PERSON" {
  return (COMPANY_TARGET_RELATIONSHIP_TYPES as readonly string[]).includes(relationshipType)
    ? "COMPANY"
    : "PERSON";
}

export async function resolveOrCreateNode(
  organizationId: string,
  nodeType: "COMPANY" | "PERSON",
  refId: string
): Promise<{ id: string } | null> {
  let label: string | null = null;

  if (nodeType === "COMPANY") {
    const company = await prisma.company.findFirst({
      where: { id: refId, organizationId },
      select: { id: true, name: true },
    });
    if (!company) return null;
    label = company.name ?? "Unnamed company";
  } else {
    const contact = await prisma.contact.findFirst({
      where: { id: refId, organizationId },
      select: { id: true, name: true, email: true },
    });
    if (!contact) return null;
    label = contact.name || contact.email || "Unnamed contact";
  }

  return prisma.customerGraphNode.upsert({
    where: {
      organizationId_nodeType_refId: {
        organizationId,
        nodeType: nodeType as any,
        refId,
      },
    },
    update: {},
    create: {
      organizationId,
      nodeType: nodeType as any,
      refId,
      label,
      source: "system",
    },
    select: { id: true },
  });
}

export async function wouldCreateCycle(
  organizationId: string,
  fromNodeId: string,
  toNodeId: string
): Promise<boolean> {
  const visited = new Set<string>();
  const stack: string[] = [toNodeId];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === fromNodeId) return true;
    if (visited.has(current)) continue;
    visited.add(current);

    const outgoingEdges = await prisma.customerGraphEdge.findMany({
      where: {
        organizationId,
        fromNodeId: current,
        relationshipType: { in: HIERARCHICAL_RELATIONSHIP_TYPES as any },
      },
      select: { toNodeId: true },
    });

    for (const edge of outgoingEdges) {
      if (!visited.has(edge.toNodeId)) stack.push(edge.toNodeId);
    }
  }

  return false;
}

export async function upsertRelationshipEdge(params: {
  organizationId: string;
  fromNodeId: string;
  toNodeId: string;
  relationshipType: RelationshipType;
  influenceLevel?: InfluenceLevel;
  role?: string;
  strength?: number;
}): Promise<RelationshipEdgeDTO> {
  const edge = await prisma.customerGraphEdge.upsert({
    where: {
      organizationId_fromNodeId_toNodeId_relationshipType: {
        organizationId: params.organizationId,
        fromNodeId: params.fromNodeId,
        toNodeId: params.toNodeId,
        relationshipType: params.relationshipType as any,
      },
    },
    create: {
      organizationId: params.organizationId,
      fromNodeId: params.fromNodeId,
      toNodeId: params.toNodeId,
      relationshipType: params.relationshipType as any,
      influenceLevel: (params.influenceLevel as any) ?? null,
      role: params.role ?? null,
      strength: params.strength ?? 0.5,
      source: "user",
    },
    update: {
      influenceLevel: (params.influenceLevel as any) ?? null,
      role: params.role ?? null,
      ...(params.strength !== undefined ? { strength: params.strength } : {}),
    },
  });

  return toEdgeDTO(edge);
}

export async function deleteRelationshipEdge(params: {
  organizationId: string;
  fromNodeId: string;
  toNodeId: string;
  relationshipType: RelationshipType;
}): Promise<{ deletedCount: number }> {
  const result = await prisma.customerGraphEdge.deleteMany({
    where: {
      organizationId: params.organizationId,
      fromNodeId: params.fromNodeId,
      toNodeId: params.toNodeId,
      relationshipType: params.relationshipType as any,
    },
  });

  return { deletedCount: result.count };
}

export async function listRelationships(
  organizationId: string,
  companyNodeId: string
): Promise<RelationshipEdgeDTO[]> {
  const allRelationshipTypes = [
    ...COMPANY_TARGET_RELATIONSHIP_TYPES,
    ...STAKEHOLDER_RELATIONSHIP_TYPES,
  ];

  const edges = await prisma.customerGraphEdge.findMany({
    where: {
      organizationId,
      OR: [{ fromNodeId: companyNodeId }, { toNodeId: companyNodeId }],
      relationshipType: { in: allRelationshipTypes as any },
    },
    orderBy: { createdAt: "asc" },
  });

  return edges.map(toEdgeDTO);
}