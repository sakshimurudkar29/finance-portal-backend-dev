import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { getCustomerGraph } from "../services/graph/graphProjection.service";

export const customerGraphRouter = Router();

const graphQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(5).default(2),
});

/**
 * @openapi
 * /api/customers/{id}/graph:
 *   get:
 *     tags: [Customer Graph]
 *     summary: Get the customer relationship graph
 *     description: Returns nodes and edges for the customer graph rooted at the given contact, up to the requested depth (BFS traversal).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Contact ID (customer/person the graph is centered on)
 *       - in: query
 *         name: depth
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 5
 *           default: 2
 *     responses:
 *       200:
 *         description: Graph DTO with nodes and edges
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 rootNodeId:
 *                   type: string
 *                 depth:
 *                   type: integer
 *                 nodes:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       nodeType:
 *                         type: string
 *                         enum: [PERSON, COMPANY, STAKEHOLDER, DEAL, PRODUCT, SUBSCRIPTION, INTERACTION, DOCUMENT, PAYMENT, AI_ACTION]
 *                       refId:
 *                         type: string
 *                       label:
 *                         type: string
 *                       metadata:
 *                         type: object
 *                         nullable: true
 *                       source:
 *                         type: string
 *                 edges:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       fromNodeId:
 *                         type: string
 *                       toNodeId:
 *                         type: string
 *                       relationshipType:
 *                         type: string
 *                         enum: [WORKS_AT, STAKEHOLDER_OF, HAS_DEAL, INVOLVES_PRODUCT, HAS_SUBSCRIPTION, HAD_INTERACTION, ATTACHED_DOCUMENT, GENERATED_PAYMENT, TRIGGERED_ACTION, RELATED_TO]
 *                       strength:
 *                         type: number
 *                         minimum: 0
 *                         maximum: 1
 *                       source:
 *                         type: string
 *       404:
 *         description: Customer graph node not found
 *       400:
 *         description: Validation error
 *       401:
 *         description: Missing or invalid authentication token
 */
customerGraphRouter.get("/:id/graph", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;
    const { depth } = graphQuerySchema.parse(req.query);

    // Verify the contact exists in this org (tenant isolation at the API boundary)
    const contact = await prisma.contact.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });

    if (!contact) {
      return next(AppError.notFound("Customer not found."));
    }

    const rootNode = await prisma.customerGraphNode.findFirst({
      where: {
        organizationId,
        nodeType: "PERSON",
        refId: id,
      },
    });

    if (!rootNode) {
      return next(AppError.notFound("No graph data exists for this customer yet."));
    }

    const graph = await getCustomerGraph(organizationId, rootNode.id, depth);

    return res.status(200).json(graph);
  } catch (err) {
    return next(err);
  }
});