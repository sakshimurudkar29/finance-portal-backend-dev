import "dotenv/config";
import { prisma } from "../lib/prisma";
import { upsertGraphNode, upsertGraphEdge } from "../services/graph/graphProjection.service";

async function main() {
  const org = await prisma.organization.findFirst({ where: { slug: "zyoris" } });
  if (!org) {
    throw new Error("Default organization not found — run `npm run seed roles` first.");
  }

  // Pick an existing contact to anchor the graph on. If none exists, create one.
  let contact = await prisma.contact.findFirst({ where: { organizationId: org.id } });
  if (!contact) {
    contact = await prisma.contact.create({
      data: {
        organizationId: org.id,
        name: "Graph Fixture Contact",
        email: "graph.fixture@example.com",
      },
    });
  }

  const company = await prisma.company.findFirst({ where: { organizationId: org.id } });
  const deal = await prisma.deal.findFirst({ where: { organizationId: org.id } });

  // ---- Nodes ----
  const personNode = await upsertGraphNode({
    organizationId: org.id,
    nodeType: "PERSON",
    refId: contact.id,
    label: contact.name,
  });

  const companyNode = company
    ? await upsertGraphNode({
        organizationId: org.id,
        nodeType: "COMPANY",
        refId: company.id,
        label: company.name,
      })
    : null;

  const dealNode = deal
    ? await upsertGraphNode({
        organizationId: org.id,
        nodeType: "DEAL",
        refId: deal.id,
        label: deal.name,
      })
    : null;

  const product = await prisma.product.upsert({
    where: { id: "fixture-product-1" },
    update: {},
    create: {
      id: "fixture-product-1",
      organizationId: org.id,
      name: "Fixture Product",
      description: "Seeded for graph fixtures",
    },
  });
  const productNode = await upsertGraphNode({
    organizationId: org.id,
    nodeType: "PRODUCT",
    refId: product.id,
    label: product.name,
  });

  const subscription = await prisma.subscription.upsert({
    where: { id: "fixture-subscription-1" },
    update: {},
    create: {
      id: "fixture-subscription-1",
      organizationId: org.id,
      contactId: contact.id,
      productId: product.id,
      status: "active",
    },
  });
  const subscriptionNode = await upsertGraphNode({
    organizationId: org.id,
    nodeType: "SUBSCRIPTION",
    refId: subscription.id,
    label: `Subscription - ${product.name}`,
  });

  const interaction = await prisma.interaction.upsert({
    where: { id: "fixture-interaction-1" },
    update: {},
    create: {
      id: "fixture-interaction-1",
      organizationId: org.id,
      contactId: contact.id,
      channel: "EMAIL",
      summary: "Fixture interaction for graph seed",
    },
  });
  const interactionNode = await upsertGraphNode({
    organizationId: org.id,
    nodeType: "INTERACTION",
    refId: interaction.id,
    label: "Email interaction",
  });

  const aiAction = await prisma.aIAction.upsert({
    where: { id: "fixture-ai-action-1" },
    update: {},
    create: {
      id: "fixture-ai-action-1",
      organizationId: org.id,
      actionType: "NBA_GENERATED",
      targetEntityType: "CONTACT",
      targetEntityId: contact.id,
    },
  });
  const aiActionNode = await upsertGraphNode({
    organizationId: org.id,
    nodeType: "AI_ACTION",
    refId: aiAction.id,
    label: "NBA suggestion",
  });

  const payment = await prisma.payment.findFirst({ where: { invoice: { organizationId: org.id } } });
  const paymentNode = payment
    ? await upsertGraphNode({
        organizationId: org.id,
        nodeType: "PAYMENT",
        refId: payment.id,
        label: `Payment ${payment.id}`,
      })
    : null;

  const fileUpload = await prisma.fileUpload.findFirst({ where: { organizationId: org.id } });
  const documentNode = fileUpload
    ? await upsertGraphNode({
        organizationId: org.id,
        nodeType: "DOCUMENT",
        refId: fileUpload.id,
        label: fileUpload.fileName,
      })
    : null;

  // ---- Edges ----
  if (companyNode) {
    await upsertGraphEdge({
      organizationId: org.id,
      fromNodeId: personNode.id,
      toNodeId: companyNode.id,
      relationshipType: "WORKS_AT",
      strength: 0.9,
    });
  }

  if (dealNode) {
    await upsertGraphEdge({
      organizationId: org.id,
      fromNodeId: personNode.id,
      toNodeId: dealNode.id,
      relationshipType: "HAS_DEAL",
      strength: 0.8,
    });
  }

  await upsertGraphEdge({
    organizationId: org.id,
    fromNodeId: personNode.id,
    toNodeId: subscriptionNode.id,
    relationshipType: "HAS_SUBSCRIPTION",
    strength: 0.7,
  });

  await upsertGraphEdge({
    organizationId: org.id,
    fromNodeId: subscriptionNode.id,
    toNodeId: productNode.id,
    relationshipType: "INVOLVES_PRODUCT",
    strength: 0.9,
  });

  await upsertGraphEdge({
    organizationId: org.id,
    fromNodeId: personNode.id,
    toNodeId: interactionNode.id,
    relationshipType: "HAD_INTERACTION",
    strength: 0.6,
  });

  await upsertGraphEdge({
    organizationId: org.id,
    fromNodeId: interactionNode.id,
    toNodeId: aiActionNode.id,
    relationshipType: "TRIGGERED_ACTION",
    strength: 0.5,
  });

  if (paymentNode && dealNode) {
    await upsertGraphEdge({
      organizationId: org.id,
      fromNodeId: dealNode.id,
      toNodeId: paymentNode.id,
      relationshipType: "GENERATED_PAYMENT",
      strength: 0.8,
    });
  }

  if (documentNode) {
    await upsertGraphEdge({
      organizationId: org.id,
      fromNodeId: personNode.id,
      toNodeId: documentNode.id,
      relationshipType: "ATTACHED_DOCUMENT",
      strength: 0.4,
    });
  }

  console.log("Graph fixture seeded for contact:", contact.id, contact.name);
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });