import request from "supertest";
import { app } from "../src/app";
import { signAccessToken } from "../src/middleware/auth";
import { prisma } from "../src/lib/prisma";

describe("Customer Relationship Hierarchy API Integration Tests", () => {
  const orgA = "org_rel_alpha";

  const tokenOrgA = signAccessToken({
    userId: "user_rel_1",
    role: "ADMIN",
    organizationId: orgA,
  });

  const companyA = { id: "company_a", organizationId: orgA, name: "Wayne Enterprises" };
  const companyB = { id: "company_b", organizationId: orgA, name: "Wayne Foundation" };
  const contactA = { id: "contact_a", organizationId: orgA, name: "Bruce Wayne", email: "bruce@wayne.com" };

  const nodeA = { id: "node_company_a", organizationId: orgA, nodeType: "COMPANY", refId: "company_a" };
  const nodeB = { id: "node_company_b", organizationId: orgA, nodeType: "COMPANY", refId: "company_b" };
  const nodeContactA = { id: "node_contact_a", organizationId: orgA, nodeType: "PERSON", refId: "contact_a" };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      return { id: where.id, isActive: true, isSuspended: false, organizationId: orgA } as any;
    });
  });

  describe("GET /api/customers/:id/relationships", () => {
    it("returns an empty list when the company has no graph node yet", async () => {
      jest.spyOn(prisma.company, "findFirst").mockResolvedValueOnce(companyA as any);
      jest.spyOn(prisma.customerGraphNode, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .get("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.relationships).toEqual([]);
    });

    it("returns 404 when the company does not belong to the tenant", async () => {
      jest.spyOn(prisma.company, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .get("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(404);
    });

    it("lists existing relationship edges for the company", async () => {
      jest.spyOn(prisma.company, "findFirst").mockResolvedValueOnce(companyA as any);
      jest.spyOn(prisma.customerGraphNode, "findFirst").mockResolvedValueOnce(nodeA as any);
      jest.spyOn(prisma.customerGraphEdge, "findMany").mockResolvedValueOnce([
        {
          id: "edge_1",
          fromNodeId: nodeA.id,
          toNodeId: nodeB.id,
          relationshipType: "PARTNER_OF",
          influenceLevel: null,
          role: null,
          strength: 0.5,
          source: "user",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ] as any);

      const res = await request(app)
        .get("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.relationships).toHaveLength(1);
      expect(res.body.relationships[0].relationshipType).toBe("PARTNER_OF");
    });
  });

  describe("POST /api/customers/:id/relationships", () => {
    it("creates a PARTNER_OF relationship between two companies", async () => {
      jest.spyOn(prisma.company, "findFirst")
        .mockResolvedValueOnce(companyA as any)
        .mockResolvedValueOnce(companyA as any)
        .mockResolvedValueOnce(companyB as any);
      jest.spyOn(prisma.customerGraphNode, "upsert")
        .mockResolvedValueOnce(nodeA as any)
        .mockResolvedValueOnce(nodeB as any);
      jest.spyOn(prisma.customerGraphEdge, "upsert").mockResolvedValueOnce({
        id: "edge_new",
        fromNodeId: nodeA.id,
        toNodeId: nodeB.id,
        relationshipType: "PARTNER_OF",
        influenceLevel: null,
        role: null,
        strength: 0.5,
        source: "user",
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const res = await request(app)
        .post("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ toId: "company_b", relationshipType: "PARTNER_OF" });

      expect(res.status).toBe(201);
      expect(res.body.relationship.relationshipType).toBe("PARTNER_OF");
      expect(res.body.relationship.fromNodeId).toBe(nodeA.id);
      expect(res.body.relationship.toNodeId).toBe(nodeB.id);
    });

    it("is idempotent — repeat POST for the same pair+type upserts rather than duplicating", async () => {
      jest.spyOn(prisma.company, "findFirst")
        .mockResolvedValue(companyA as any);
      jest.spyOn(prisma.customerGraphNode, "upsert")
        .mockResolvedValue(nodeA as any);
      const upsertSpy = jest.spyOn(prisma.customerGraphEdge, "upsert").mockResolvedValue({
        id: "edge_stable_id",
        fromNodeId: nodeA.id,
        toNodeId: nodeB.id,
        relationshipType: "PARTNER_OF",
        influenceLevel: null,
        role: null,
        strength: 0.5,
        source: "user",
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const send = () =>
        request(app)
          .post("/api/customers/company_a/relationships")
          .set("Authorization", `Bearer ${tokenOrgA}`)
          .send({ toId: "company_b", relationshipType: "PARTNER_OF" });

      const first = await send();
      const second = await send();

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(first.body.relationship.id).toBe(second.body.relationship.id);
      expect(upsertSpy).toHaveBeenCalledTimes(2);
      const [firstCallArgs] = upsertSpy.mock.calls;
      expect((firstCallArgs[0] as any).where).toHaveProperty(
        "organizationId_fromNodeId_toNodeId_relationshipType"
      );
    });

    it("persists role and influenceLevel for stakeholder relationships and returns them", async () => {
      jest.spyOn(prisma.company, "findFirst").mockResolvedValueOnce(companyA as any);
      jest.spyOn(prisma.customerGraphNode, "upsert").mockResolvedValueOnce(nodeA as any);
      jest.spyOn(prisma.contact, "findFirst").mockResolvedValueOnce(contactA as any);
      jest.spyOn(prisma.customerGraphNode, "upsert").mockResolvedValueOnce(nodeContactA as any);
      jest.spyOn(prisma.customerGraphEdge, "upsert").mockResolvedValueOnce({
        id: "edge_stakeholder",
        fromNodeId: nodeA.id,
        toNodeId: nodeContactA.id,
        relationshipType: "DECISION_MAKER_OF",
        influenceLevel: "HIGH",
        role: "CFO",
        strength: 0.5,
        source: "user",
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const res = await request(app)
        .post("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          toId: "contact_a",
          relationshipType: "DECISION_MAKER_OF",
          role: "CFO",
          influenceLevel: "HIGH",
        });

      expect(res.status).toBe(201);
      expect(res.body.relationship.role).toBe("CFO");
      expect(res.body.relationship.influenceLevel).toBe("HIGH");
    });

    it("rejects a stakeholder relationship missing both role and influenceLevel", async () => {
      const res = await request(app)
        .post("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ toId: "contact_a", relationshipType: "INFLUENCER_OF" });

      expect(res.status).toBe(400);
    });

    it("blocks a PARENT_OF relationship that would create a cycle", async () => {
      jest.spyOn(prisma.company, "findFirst")
        .mockResolvedValueOnce(companyA as any)
        .mockResolvedValueOnce(companyA as any)
        .mockResolvedValueOnce(companyB as any);
      jest.spyOn(prisma.customerGraphNode, "upsert")
        .mockResolvedValueOnce(nodeA as any)
        .mockResolvedValueOnce(nodeB as any);
      jest.spyOn(prisma.customerGraphEdge, "findMany").mockImplementation(async ({ where }: any) => {
        if (where.fromNodeId === nodeB.id) {
          return [{ toNodeId: nodeA.id }] as any;
        }
        return [] as any;
      });

      const res = await request(app)
        .post("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ toId: "company_b", relationshipType: "PARENT_OF" });

      expect(res.status).toBe(409);
    });

    it("rejects relating a company to itself", async () => {
      const res = await request(app)
        .post("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ toId: "company_a", relationshipType: "PARTNER_OF" });

      expect(res.status).toBe(400);
    });

    it("returns 404 when the target company/contact does not exist in the tenant", async () => {
      jest.spyOn(prisma.company, "findFirst")
        .mockResolvedValueOnce(companyA as any)
        .mockResolvedValueOnce(companyA as any)
        .mockResolvedValueOnce(null);

      const res = await request(app)
        .post("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ toId: "company_missing", relationshipType: "PARTNER_OF" });

      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/customers/:id/relationships", () => {
    it("deletes an existing relationship", async () => {
      jest.spyOn(prisma.company, "findFirst").mockResolvedValueOnce(companyA as any);
      jest.spyOn(prisma.customerGraphNode, "findFirst")
        .mockResolvedValueOnce(nodeA as any)
        .mockResolvedValueOnce(nodeB as any);
      jest.spyOn(prisma.customerGraphEdge, "deleteMany").mockResolvedValueOnce({ count: 1 } as any);

      const res = await request(app)
        .delete("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ toId: "company_b", relationshipType: "PARTNER_OF" });

      expect(res.status).toBe(200);
      expect(res.body.deleted).toBe(true);
    });

    it("is idempotent — deleting an already-absent relationship succeeds with deleted:false", async () => {
      jest.spyOn(prisma.company, "findFirst").mockResolvedValueOnce(companyA as any);
      jest.spyOn(prisma.customerGraphNode, "findFirst")
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);

      const res = await request(app)
        .delete("/api/customers/company_a/relationships")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ toId: "company_b", relationshipType: "PARTNER_OF" });

      expect(res.status).toBe(200);
      expect(res.body.deleted).toBe(false);
    });
  });
});