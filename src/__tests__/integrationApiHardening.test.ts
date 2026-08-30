import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { IntegrationConnectorService } from "../services/integrationConnector.service";

jest.mock("axios");
jest.mock("../lib/prisma", () => ({
  prisma: {
    integration: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    integrationCredential: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    syncRun: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

const mockPrisma = prisma as unknown as {
  integration: {
    findMany: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
    upsert: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  integrationCredential: {
    create: jest.Mock;
    findFirst: jest.Mock;
    update: jest.Mock;
  };
  syncRun: {
    create: jest.Mock;
    findMany: jest.Mock;
  };
  user: {
    findUnique: jest.Mock;
  };
  $transaction: jest.Mock;
};

describe("Integration Engine API Hardening, Validation, Security & Versioning", () => {
  const orgA = "org_aaaa_1111";
  const orgB = "org_bbbb_2222";
  const userA = "usr_user_aaaa";
  const userB = "usr_user_bbbb";

  let adminTokenOrgA: string;
  let adminTokenOrgB: string;

  beforeEach(() => {
    jest.clearAllMocks();

    adminTokenOrgA = signAccessToken({
      userId: userA,
      role: "ADMIN",
      organizationId: orgA,
    });

    adminTokenOrgB = signAccessToken({
      userId: userB,
      role: "ADMIN",
      organizationId: orgB,
    });

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userA) {
        return { id: userA, isActive: true, isSuspended: false, organizationId: orgA };
      }
      if (where.id === userB) {
        return { id: userB, isActive: true, isSuspended: false, organizationId: orgB };
      }
      return null;
    });

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<any>) => {
      return callback(mockPrisma);
    });

    mockPrisma.integration.findMany.mockResolvedValue([]);
    mockPrisma.integration.findFirst.mockResolvedValue(null);
    mockPrisma.integrationCredential.create.mockResolvedValue({ id: "cred_1" });
    mockPrisma.integrationCredential.findFirst.mockResolvedValue(null);
    mockPrisma.integrationCredential.update.mockResolvedValue({});
  });

  describe("1. URL Validation", () => {
    it("should reject invalid baseUrl on integration creation (400 VALIDATION_ERROR)", async () => {
      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "CUSTOM_API",
          name: "My Custom API",
          baseUrl: "not-a-valid-url",
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "baseUrl",
            message: expect.stringContaining("Invalid URL"),
          }),
        ])
      );
    });

    it("should reject protocol-relative or non-http URLs (e.g. ftp:// or //invalid)", async () => {
      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "CUSTOM_API",
          baseUrl: "ftp://example.com/api",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    it("should reject invalid URLs inside nested config objects", async () => {
      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "SALESFORCE",
          config: {
            instanceUrl: "://broken-url",
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "config",
            message: expect.stringContaining("invalid URLs"),
          }),
        ])
      );
    });

    it("should accept valid HTTPS URLs", async () => {
      mockPrisma.integration.upsert.mockResolvedValue({
        id: "int_valid_url",
        organizationId: orgA,
        provider: "CUSTOM_API",
        name: "Valid API",
        status: "ACTIVE",
        enabled: true,
      });

      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "CUSTOM_API",
          name: "Valid API",
          baseUrl: "https://api.example.com/v1",
        });

      expect(res.status).toBe(201);
      expect(res.body.integration).toBeDefined();
    });
  });

  describe("2. Authentication & Authorization Negative Tests", () => {
    it("should return 401 when calling protected endpoint without Authorization header", async () => {
      const res = await request(app).get("/api/v1/integrations");

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("UNAUTHORIZED");
      expect(res.body.requestId).toBeDefined();
    });

    it("should return 401 when Authorization header is malformed (no Bearer prefix)", async () => {
      const res = await request(app)
        .get("/api/v1/integrations")
        .set("Authorization", "Basic dXNlcjpwYXNz");

      expect(res.status).toBe(401);
      expect(res.body.error).toBe("UNAUTHORIZED");
    });

    it("should return 401 when Bearer token is invalid or corrupted", async () => {
      const res = await request(app)
        .get("/api/v1/integrations")
        .set("Authorization", "Bearer this-is-not-a-valid-jwt-token");

      expect(res.status).toBe(401);
      expect(res.body.error).toBe("INVALID_TOKEN");
    });

    it("should enforce tenant isolation (User in Org B cannot read Org A's integration)", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get("/api/v1/integrations/int_orgA_secret")
        .set("Authorization", `Bearer ${adminTokenOrgB}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("NOT_FOUND");
    });
  });

  describe("3. Payload & Schema Validation", () => {
    it("should reject creation payload with missing required provider field", async () => {
      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          name: "Missing Provider",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "provider" }),
        ])
      );
    });

    it("should reject unsupported provider enum value", async () => {
      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "UNSUPPORTED_CRM_XYZ",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details[0].message).toContain("Supported providers");
    });

    it("should reject unsupported authentication method enum value", async () => {
      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "STRIPE",
          authType: "MAGIC_LINK_AUTH",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details[0].message).toContain("Unsupported authentication method");
    });

    it("should reject PATCH with unrecognized fields (strict schema enforcement)", async () => {
      const res = await request(app)
        .patch("/api/v1/integrations/int_123")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          unrecognizedRandomKey: "malicious_injection",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    it("should reject execute action without required action property", async () => {
      const res = await request(app)
        .post("/api/v1/integrations/int_123/execute")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "action" }),
        ])
      );
    });

    it("should reject rotate-credentials if all secret fields are omitted", async () => {
      const res = await request(app)
        .post("/api/v1/integrations/int_123/rotate-credentials")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });
  });

  describe("4. Security & Secret Protection", () => {
    it("should never leak plaintext test secrets in validation error responses", async () => {
      const plainSecret = "sk_live_super_secret_never_leak_in_errors_12345";
      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "CUSTOM_API",
          apiKey: plainSecret,
          baseUrl: "invalid-url",
        });

      expect(res.status).toBe(400);
      const responseStr = JSON.stringify(res.body);
      expect(responseStr).not.toContain(plainSecret);
    });

    it("should never return encrypted vault ciphertext or raw secrets in 201 creation response", async () => {
      const testSecret = "sk_test_api_key_for_testing_secrecy";
      mockPrisma.integration.upsert.mockResolvedValue({
        id: "int_sec_test",
        organizationId: orgA,
        provider: "STRIPE",
        name: "Stripe Payment",
        status: "ACTIVE",
        enabled: true,
      });

      const res = await request(app)
        .post("/api/v1/integrations")
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          provider: "STRIPE",
          apiKey: testSecret,
        });

      expect(res.status).toBe(201);
      const responseStr = JSON.stringify(res.body);
      expect(responseStr).not.toContain(testSecret);
      expect(responseStr).not.toContain("v1:");
    });
  });

  describe("5. Centralized Exception Handling & 500 Sanitization", () => {
    it("should safely handle unexpected exceptions with HTTP 500 without leaking stack traces or internals", async () => {
      jest.spyOn(IntegrationConnectorService, "getMarketplaceConnectors").mockImplementationOnce(() => {
        throw new Error("Violent database disconnection / unhandled internal exception");
      });

      const res = await request(app)
        .get("/api/v1/integrations/connectors")
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("INTERNAL_ERROR");
      expect(res.body.message).toBe("An unexpected error occurred. Please try again or contact support.");
      expect(res.body.requestId).toBeDefined();

      const responseStr = JSON.stringify(res.body);
      expect(responseStr).not.toContain("stack");
      expect(responseStr).not.toContain("Error:");
      expect(responseStr).not.toContain("node_modules");
      expect(responseStr).not.toContain("src/");
    });
  });

  describe("6. API Versioning & Backward Compatibility", () => {
    it("should support versioned route /api/v1/integrations/connectors", async () => {
      const res = await request(app)
        .get("/api/v1/integrations/connectors")
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.connectors).toBeDefined();
      expect(Array.isArray(res.body.connectors)).toBe(true);
    });

    it("should preserve backward compatibility for unversioned route /api/integrations/connectors", async () => {
      const res = await request(app)
        .get("/api/integrations/connectors")
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.connectors).toBeDefined();
      expect(Array.isArray(res.body.connectors)).toBe(true);
    });

    it("should preserve backward compatibility for root route /integrations/connectors", async () => {
      const res = await request(app)
        .get("/integrations/connectors")
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.connectors).toBeDefined();
    });
  });
});

