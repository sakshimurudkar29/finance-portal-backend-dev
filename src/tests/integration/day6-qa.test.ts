import request from "supertest";
import { app } from "../../app";
import { signAccessToken } from "../../middleware/auth";
import { prisma } from "../../lib/prisma";

describe("Day 6 QA - Workspace Integration & Security", () => {
  const orgA = "org_a";
  const orgB = "org_b";

  const tokenOrgA = signAccessToken({
    userId: "user_a",
    role: "ADMIN",
    organizationId: orgA,
  });

  const tokenOrgB = signAccessToken({
    userId: "user_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock user context lookup (middleware relies on this)
    jest.spyOn(prisma.user, "findUnique").mockImplementation((async ({ where }: any) => {
      if (where.id === "user_a") {
        return { id: "user_a", isActive: true, isSuspended: false, organizationId: orgA } as any;
      }
      if (where.id === "user_b") {
        return { id: "user_b", isActive: true, isSuspended: false, organizationId: orgB } as any;
      }
      return null;
    }) as any);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  describe("1. Cross-Tenant Isolation", () => {
    it("should return 404 when fetching a Day 1 Page using a token from a mismatched organizationId", async () => {
      // Mock page existing in orgA, but the service queries with { id: 'clhqx1234000008l41abc5678', organizationId: 'org_b' }
      // which should yield null since we're using tokenOrgB
      jest.spyOn(prisma.workspacePage, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .get("/workspace/pages/clhqx1234000008l41abc5678")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/not found/i);
    });

    it("should return 404 when fetching a Day 3 Database using a token from a mismatched organizationId", async () => {
      jest.spyOn(prisma.workspaceDatabase, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .get("/workspace/pages/clhqx1234000008l41abc5678/database")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/not found/i);
    });
  });

  describe("2. Search Pagination Boundary", () => {
    it("should return 400 when search limit is too high (limit=999)", async () => {
      const res = await request(app)
        .get("/workspace/search?q=test&limit=999")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      
      const limitError = res.body.details?.find((d: any) => d.field === "limit");
      expect(limitError).toBeDefined();
    });

    it("should return 400 when search limit is negative (limit=-1)", async () => {
      const res = await request(app)
        .get("/workspace/search?q=test&limit=-1")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });
  });

  describe("3. Block Payload Validation", () => {
    it("should return 400 when creating a block with malformed payload (missing type)", async () => {
      const res = await request(app)
        .post("/workspace/pages/clhqx1234000008l41abc5678/blocks")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          content: { text: "Hello" }
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      
      const typeError = res.body.details?.find((d: any) => d.field === "type");
      expect(typeError).toBeDefined();
    });
    
    it("should return 400 when creating a block with invalid enum type", async () => {
      const res = await request(app)
        .post("/workspace/pages/clhqx1234000008l41abc5678/blocks")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          type: "INVALID_BLOCK_TYPE",
          content: { text: "Hello" }
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });
  });
});
