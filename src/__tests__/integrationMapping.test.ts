import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";

jest.mock("../lib/prisma", () => ({
  prisma: {
    integration: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      upsert: jest.fn(),
    },
    integrationCredential: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
    integrationMapping: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      upsert: jest.fn(),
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

const mockPrisma = prisma as any;

describe("Integration Field Mapping CRUD, Validation, Persistence & Activation", () => {
  const orgA = "org_aaaa_1111";
  const orgB = "org_bbbb_2222";
  const userA = "usr_user_aaaa";
  const userB = "usr_user_bbbb";
  const userViewer = "usr_viewer_aaaa";

  let adminTokenOrgA: string;
  let adminTokenOrgB: string;
  let viewerTokenOrgA: string;

  const sampleIntegrationId = "int_hubspot_001";
  const sampleMappingId = "map_sample_12345";

  let storedContainers: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    storedContainers = [];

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

    viewerTokenOrgA = signAccessToken({
      userId: userViewer,
      role: "EMPLOYEE",
      organizationId: orgA,
    });

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userA) {
        return { id: userA, isActive: true, isSuspended: false, organizationId: orgA };
      }
      if (where.id === userB) {
        return { id: userB, isActive: true, isSuspended: false, organizationId: orgB };
      }
      if (where.id === userViewer) {
        return { id: userViewer, isActive: true, isSuspended: false, organizationId: orgA };
      }
      return null;
    });

    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<any>) => {
      return callback(mockPrisma);
    });

    // Default Integration mock (HubSpot Integration in Org A)
    mockPrisma.integration.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === sampleIntegrationId && where.organizationId === orgA) {
        return {
          id: sampleIntegrationId,
          organizationId: orgA,
          provider: "HUBSPOT",
          name: "HubSpot CRM",
          category: "CRM",
          status: "INACTIVE",
          enabled: false,
          config: {},
        };
      }
      return null;
    });

    // In-memory mock for IntegrationMapping persistence
    mockPrisma.integrationMapping.findUnique.mockImplementation(async ({ where }: any) => {
      const key = where.organizationId_integrationId_sourceEntity_targetEntity_direction;
      if (!key) return null;
      return (
        storedContainers.find(
          (c) =>
            c.organizationId === key.organizationId &&
            c.integrationId === key.integrationId &&
            c.sourceEntity === key.sourceEntity &&
            c.targetEntity === key.targetEntity
        ) || null
      );
    });

    mockPrisma.integrationMapping.findMany.mockImplementation(async ({ where }: any) => {
      return storedContainers.filter((c) => {
        if (where.organizationId && c.organizationId !== where.organizationId) return false;
        if (where.integrationId && c.integrationId !== where.integrationId) return false;
        if (where.sourceEntity && c.sourceEntity !== where.sourceEntity) return false;
        if (where.targetEntity && c.targetEntity !== where.targetEntity) return false;
        return true;
      });
    });

    mockPrisma.integrationMapping.upsert.mockImplementation(async ({ where, create, update }: any) => {
      const key = where.organizationId_integrationId_sourceEntity_targetEntity_direction;
      const index = storedContainers.findIndex(
        (c) =>
          c.organizationId === key.organizationId &&
          c.integrationId === key.integrationId &&
          c.sourceEntity === key.sourceEntity &&
          c.targetEntity === key.targetEntity
      );
      if (index >= 0) {
        storedContainers[index] = { ...storedContainers[index], ...update };
        return storedContainers[index];
      } else {
        const newRecord = { id: `cont_${Date.now()}`, ...create };
        storedContainers.push(newRecord);
        return newRecord;
      }
    });

    mockPrisma.integrationMapping.update.mockImplementation(async ({ where, data }: any) => {
      const index = storedContainers.findIndex((c) => c.id === where.id);
      if (index >= 0) {
        storedContainers[index] = { ...storedContainers[index], ...data };
        return storedContainers[index];
      }
      return null;
    });

    mockPrisma.integration.update.mockImplementation(async ({ where, data }: any) => {
      return {
        id: where.id,
        status: data.status ?? "ACTIVE",
        enabled: data.enabled ?? true,
        lastSyncedAt: new Date(),
      };
    });
  });

  describe("1. Mapping CRUD Operations & Persistence", () => {
    it("should create a valid field mapping and persist it (POST /api/v1/integrations/:id/mappings)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "Contact",
          targetField: "email",
          status: "ACTIVE",
          confidence: 0.95,
          transformation: { type: "none" },
        });

      expect(res.status).toBe(201);
      expect(res.body.mapping).toBeDefined();
      expect(res.body.mapping.id).toBeDefined();
      expect(res.body.mapping.sourceEntity).toBe("Contact");
      expect(res.body.mapping.sourceField).toBe("email");
      expect(res.body.mapping.targetEntity).toBe("Contact");
      expect(res.body.mapping.targetField).toBe("email");
      expect(res.body.mapping.required).toBe(true); // Authoritative from Zyoris target schema
      expect(res.body.mapping.confidence).toBe(0.95);
      expect(storedContainers.length).toBe(1);
    });

    it("should list all field mappings for an integration (GET /api/v1/integrations/:id/mappings)", async () => {
      // Seed a mapping into storedContainers
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: sampleMappingId,
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "email",
            targetEntity: "Contact",
            targetField: "email",
            status: "ACTIVE",
            confidence: 1.0,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.mappings).toBeDefined();
      expect(res.body.mappings.length).toBe(1);
      expect(res.body.total).toBe(1);
      expect(res.body.mappings[0].id).toBe(sampleMappingId);
    });

    it("should retrieve a single field mapping by ID (GET /api/v1/integrations/:id/mappings/:mappingId)", async () => {
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: sampleMappingId,
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "email",
            targetEntity: "Contact",
            targetField: "email",
            status: "ACTIVE",
            confidence: 0.9,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/mappings/${sampleMappingId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.mapping).toBeDefined();
      expect(res.body.mapping.id).toBe(sampleMappingId);
      expect(res.body.mapping.sourceField).toBe("email");
    });

    it("should update an existing field mapping (PATCH /api/v1/integrations/:id/mappings/:mappingId)", async () => {
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: sampleMappingId,
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "firstname",
            targetEntity: "Contact",
            targetField: "name",
            status: "ACTIVE",
            confidence: 0.8,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const res = await request(app)
        .patch(`/api/v1/integrations/${sampleIntegrationId}/mappings/${sampleMappingId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          confidence: 0.99,
          transformation: { type: "uppercase" },
        });

      expect(res.status).toBe(200);
      expect(res.body.mapping.confidence).toBe(0.99);
      expect(res.body.mapping.transformation.type).toBe("uppercase");
    });

    it("should delete a field mapping (DELETE /api/v1/integrations/:id/mappings/:mappingId)", async () => {
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: sampleMappingId,
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "phone",
            targetEntity: "Contact",
            targetField: "phone",
            status: "ACTIVE",
            confidence: 0.85,
            required: false,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const deleteRes = await request(app)
        .delete(`/api/v1/integrations/${sampleIntegrationId}/mappings/${sampleMappingId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.success).toBe(true);

      // Verify that get after delete returns 404
      const getRes = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/mappings/${sampleMappingId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(getRes.status).toBe(404);
    });
  });

  describe("2. Request & Context Validation", () => {
    it("should reject creation with missing required fields (400 VALIDATION_ERROR)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          // missing sourceField, targetEntity, targetField
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    it("should reject invalid confidence values (< 0 or > 1)", async () => {
      const resUnder = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "Contact",
          targetField: "email",
          confidence: -0.5,
        });

      expect(resUnder.status).toBe(400);
      expect(resUnder.body.error).toBe("VALIDATION_ERROR");

      const resOver = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "Contact",
          targetField: "email",
          confidence: 1.5,
        });

      expect(resOver.status).toBe(400);
      expect(resOver.body.error).toBe("VALIDATION_ERROR");
    });

    it("should reject invalid mapping status enum", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "Contact",
          targetField: "email",
          status: "INVALID_STATUS",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    it("should reject unsupported source entity for the provider", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "UnknownEntity",
          sourceField: "some_field",
          targetEntity: "Contact",
          targetField: "email",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Source entity 'UnknownEntity' is not supported");
    });

    it("should reject nonexistent source field on valid entity", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "non_existent_source_field",
          targetEntity: "Contact",
          targetField: "email",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("does not exist on entity 'Contact'");
    });

    it("should reject invalid target entity outside Zyoris schema", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "NonExistentTargetEntity",
          targetField: "email",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("is not a valid Zyoris target entity");
    });

    it("should reject nonexistent target field on valid target entity", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "Contact",
          targetField: "non_existent_target_field",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("does not exist on target entity 'Contact'");
    });
  });

  describe("3. Required Target Field Validation Before Activation", () => {
    it("should reject activation when required target fields are missing (400 REQUIRED_FIELDS_UNMAPPED)", async () => {
      // In Contact target entity, both `name` and `email` are required.
      // Configure ONLY `name` mapped, leaving `email` unmapped.
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: "map_1",
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "firstname",
            targetEntity: "Contact",
            targetField: "name",
            status: "ACTIVE",
            confidence: 1.0,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const res = await request(app)
        .patch(`/api/v1/integrations/${sampleIntegrationId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          status: "ACTIVE",
          isEnabled: true,
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("REQUIRED_FIELDS_UNMAPPED");
      expect(res.body.message).toContain("email");
    });

    it("should allow activation when all required target fields are mapped", async () => {
      // Configure BOTH `name` and `email` mapped for Contact target entity
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: "map_1",
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "firstname",
            targetEntity: "Contact",
            targetField: "name",
            status: "ACTIVE",
            confidence: 1.0,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            id: "map_2",
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "email",
            targetEntity: "Contact",
            targetField: "email",
            status: "ACTIVE",
            confidence: 1.0,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const res = await request(app)
        .patch(`/api/v1/integrations/${sampleIntegrationId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          status: "ACTIVE",
          isEnabled: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.integration.status).toBe("ACTIVE");
    });

    it("should allow activation when required field is handled via transformation defaultValue", async () => {
      // `name` mapped via sourceField, `email` handled via transformation defaultValue
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: "map_1",
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "firstname",
            targetEntity: "Contact",
            targetField: "name",
            status: "ACTIVE",
            confidence: 1.0,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            id: "map_2",
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "email",
            targetEntity: "Contact",
            targetField: "email",
            status: "ACTIVE",
            confidence: 1.0,
            required: true,
            transformation: { type: "default", value: "default@company.com" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const res = await request(app)
        .patch(`/api/v1/integrations/${sampleIntegrationId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          status: "ACTIVE",
          isEnabled: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.integration.status).toBe("ACTIVE");
    });
  });

  describe("4. Transformation Preview Endpoint", () => {
    it("should preview uppercase transformation correctly (POST /api/v1/integrations/:id/mappings/preview)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings/preview`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          transformation: { type: "uppercase" },
          value: "john doe",
        });

      expect(res.status).toBe(200);
      expect(res.body.before).toBe("john doe");
      expect(res.body.after).toBe("JOHN DOE");
      expect(res.body.transformation.type).toBe("uppercase");
    });

    it("should preview trim transformation correctly", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings/preview`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          transformation: { type: "trim" },
          value: "   padded string   ",
        });

      expect(res.status).toBe(200);
      expect(res.body.before).toBe("   padded string   ");
      expect(res.body.after).toBe("padded string");
    });

    it("should reject preview with unsupported transformation type (400)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings/preview`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`)
        .send({
          transformation: { type: "eval", code: "process.exit()" },
          value: "test",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });
  });

  describe("5. Security, RBAC & Tenant Isolation", () => {
    it("should reject unauthenticated mapping requests (401 UNAUTHORIZED)", async () => {
      const res = await request(app).get(`/api/v1/integrations/${sampleIntegrationId}/mappings`);
      expect(res.status).toBe(401);
    });

    it("should enforce tenant isolation (Org B cannot read Org A mappings -> 404)", async () => {
      storedContainers.push({
        id: "cont_1",
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        sourceEntity: "Contact",
        targetEntity: "Contact",
        direction: "INBOUND",
        fieldMappings: [
          {
            id: sampleMappingId,
            integrationId: sampleIntegrationId,
            organizationId: orgA,
            sourceEntity: "Contact",
            sourceField: "email",
            targetEntity: "Contact",
            targetField: "email",
            status: "ACTIVE",
            confidence: 1.0,
            required: true,
            transformation: { type: "none" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/mappings/${sampleMappingId}`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);

      expect(res.status).toBe(404);
    });

    it("should enforce RBAC (viewer/employee cannot modify mappings -> 403)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/mappings`)
        .set("Authorization", `Bearer ${viewerTokenOrgA}`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "Contact",
          targetField: "email",
        });

      expect(res.status).toBe(403);
    });
  });
});
