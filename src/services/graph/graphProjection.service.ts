import { prisma } from "../../lib/prisma";

export interface GraphNodeDTO {
  id: string;
  nodeType: string;
  refId: string;
  label: string;
  metadata: Record<string, any> | null;
  source: string;
}

export interface GraphEdgeDTO {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relationshipType: string;
  strength: number;
  source: string;
}

export interface CustomerGraphDTO {
  rootNodeId: string;
  depth: number;
  nodes: GraphNodeDTO[];
  edges: GraphEdgeDTO[];
}

function toNodeDTO(node: {
  id: string;
  nodeType: string;
  refId: string;
  label: string;
  metadata: any;
  source: string;
}): GraphNodeDTO {
  return {
    id: node.id,
    nodeType: node.nodeType,
    refId: node.refId,
    label: node.label,
    metadata: (node.metadata as Record<string, any>) ?? null,
    source: node.source,
  };
}

function toEdgeDTO(edge: {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relationshipType: string;
  strength: number;
  source: string;
}): GraphEdgeDTO {
  return {
    id: edge.id,
    fromNodeId: edge.fromNodeId,
    toNodeId: edge.toNodeId,
    relationshipType: edge.relationshipType,
    strength: edge.strength,
    source: edge.source,
  };
}

/**
 * BFS traversal of the customer graph starting at rootNodeId, up to `depth`
 * hops away, scoped strictly to organizationId (tenant isolation).
 * Traverses edges in both directions (a node's incoming and outgoing edges)
 * since the graph is conceptually undirected for visualization purposes.
 */
export async function getCustomerGraph(
  organizationId: string,
  rootNodeId: string,
  depth: number
): Promise<CustomerGraphDTO> {
  const visitedNodeIds = new Set<string>([rootNodeId]);
  const collectedEdgeIds = new Set<string>();
  const edgesById = new Map<string, GraphEdgeDTO>();

  let frontier = [rootNodeId];

  for (let level = 0; level < depth; level++) {
    if (frontier.length === 0) break;

    const edges = await prisma.customerGraphEdge.findMany({
      where: {
        organizationId,
        OR: [{ fromNodeId: { in: frontier } }, { toNodeId: { in: frontier } }],
      },
    });

    const nextFrontier: string[] = [];

    for (const edge of edges) {
      if (!collectedEdgeIds.has(edge.id)) {
        collectedEdgeIds.add(edge.id);
        edgesById.set(edge.id, toEdgeDTO(edge));
      }

      const neighborId =
        frontier.includes(edge.fromNodeId) ? edge.toNodeId : edge.fromNodeId;

      if (!visitedNodeIds.has(neighborId)) {
        visitedNodeIds.add(neighborId);
        nextFrontier.push(neighborId);
      }
    }

    frontier = nextFrontier;
  }

  const nodes = await prisma.customerGraphNode.findMany({
    where: {
      organizationId,
      id: { in: Array.from(visitedNodeIds) },
    },
  });

  return {
    rootNodeId,
    depth,
    nodes: nodes.map(toNodeDTO),
    edges: Array.from(edgesById.values()),
  };
}

/**
 * Idempotent upsert helper — used by fixtures/seed scripts and future
 * entity-create hooks to register a node in the graph projection.
 */
export async function upsertGraphNode(params: {
  organizationId: string;
  nodeType:
    | "PERSON"
    | "COMPANY"
    | "STAKEHOLDER"
    | "DEAL"
    | "PRODUCT"
    | "SUBSCRIPTION"
    | "INTERACTION"
    | "DOCUMENT"
    | "PAYMENT"
    | "AI_ACTION";
  refId: string;
  label: string;
  metadata?: Record<string, any>;
  source?: string;
}) {
  return prisma.customerGraphNode.upsert({
    where: {
      organizationId_nodeType_refId: {
        organizationId: params.organizationId,
        nodeType: params.nodeType as any,
        refId: params.refId,
      },
    },
    update: {
      label: params.label,
      metadata: params.metadata ?? undefined,
    },
    create: {
      organizationId: params.organizationId,
      nodeType: params.nodeType as any,
      refId: params.refId,
      label: params.label,
      metadata: params.metadata ?? undefined,
      source: params.source ?? "system",
    },
  });
}

/**
 * Idempotent upsert helper for edges. Since there's no natural unique
 * constraint on (fromNodeId, toNodeId, relationshipType) yet, this does a
 * findFirst + create to stay idempotent for fixtures/seed re-runs.
 */
export async function upsertGraphEdge(params: {
  organizationId: string;
  fromNodeId: string;
  toNodeId: string;
  relationshipType:
    | "WORKS_AT"
    | "STAKEHOLDER_OF"
    | "HAS_DEAL"
    | "INVOLVES_PRODUCT"
    | "HAS_SUBSCRIPTION"
    | "HAD_INTERACTION"
    | "ATTACHED_DOCUMENT"
    | "GENERATED_PAYMENT"
    | "TRIGGERED_ACTION"
    | "RELATED_TO";
  strength?: number;
  source?: string;
}) {
  const existing = await prisma.customerGraphEdge.findFirst({
    where: {
      organizationId: params.organizationId,
      fromNodeId: params.fromNodeId,
      toNodeId: params.toNodeId,
      relationshipType: params.relationshipType as any,
    },
  });

  if (existing) {
    return existing;
  }

  return prisma.customerGraphEdge.create({
    data: {
      organizationId: params.organizationId,
      fromNodeId: params.fromNodeId,
      toNodeId: params.toNodeId,
      relationshipType: params.relationshipType as any,
      strength: params.strength ?? 0.5,
      source: params.source ?? "system",
    },
  });
}