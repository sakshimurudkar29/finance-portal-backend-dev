import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { openApiSpec } from "../docs/swagger";

jest.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn((callbackOrArray) => {
      if (typeof callbackOrArray === "function") {
        return callbackOrArray(prisma);
      }
      return Promise.all(callbackOrArray);
    }),
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    organization: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    deal: {
      count: jest.fn(),
    },
    pipeline: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    pipelineStage: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    pipelineStageRule: {
      findMany: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
    },
  },
}));

const mockPrisma = prisma as any;

describe("BE-2: Pipeline Configuration + Stage Management Test Suite", () => {
  const orgA = "org_alpha";
  const orgB = "org_beta";

  const adminTokenA = signAccessToken({
    userId: "user_admin_a",
    role: "ADMIN",
    organizationId: orgA,
  });

  const salesHeadTokenA = signAccessToken({
    userId: "user_sales_head_a",
    role: "SALES_HEAD",
    organizationId: orgA,
  });

  const memberTokenA = signAccessToken({
    userId: "user_member_a",
    role: "USER",
    organizationId: orgA,
  });

  const viewerTokenA = signAccessToken({
    userId: "user_viewer_a",
    role: "VIEWER",
    organizationId: orgA,
  });

  const adminTokenB = signAccessToken({
    userId: "user_admin_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockImplementation(({ where }: any) => {
      if (where.id === "user_admin_a" || where.id === "user_sales_head_a" || where.id === "user_member_a" || where.id === "user_viewer_a") {
        return Promise.resolve({
          id: where.id,
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
        });
      }
      if (where.id === "user_admin_b") {
        return Promise.resolve({
          id: where.id,
          isActive: true,
          isSuspended: false,
          organizationId: orgB,
        });
      }
      return Promise.resolve(null);
    });

    mockPrisma.organization.findFirst.mockResolvedValue({
      id: orgA,
      name: "Alpha Corp",
      slug: "alpha-corp",
      isActive: true,
    });
  });

  // ==========================================================================
  // 1. PIPELINE CRUD OPERATIONS & MULTI-MOTION CONFIGURATION
  // ==========================================================================
  describe("1. Pipeline Configuration CRUD", () => {
    it("should allow ADMIN to create a pipeline configured for product, region, BU, and motion", async () => {
      const mockCreatedPipeline = {
        id: "pipe_101",
        organizationId: orgA,
        name: "Enterprise Software Pipeline",
        description: "Deals with ACV > $50k",
        product: "Cloud ERP",
        region: "North America",
        businessUnit: "Enterprise",
        salesMotion: "OUTBOUND",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        stages: [
          {
            id: "stage_1",
            pipelineId: "pipe_101",
            name: "Discovery",
            description: "Initial discovery call",
            order: 1,
            requiredFields: ["amount", "contactId"],
            entryCriteria: [{ field: "leadScore", operator: "GREATER_THAN", value: 50 }],
            exitCriteria: [{ field: "budgetConfirmed", operator: "EQUALS", value: true }],
            validationRules: [{ ruleType: "MIN_AMOUNT", params: { min: 1000 }, errorMessage: "Amount must be >= 1000" }],
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      };

      mockPrisma.pipeline.create.mockResolvedValue(mockCreatedPipeline);
      mockPrisma.pipeline.findUnique.mockResolvedValue(mockCreatedPipeline);

      const res = await request(app)
        .post("/pipelines")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Enterprise Software Pipeline",
          description: "Deals with ACV > $50k",
          product: "Cloud ERP",
          region: "North America",
          businessUnit: "Enterprise",
          salesMotion: "OUTBOUND",
          stages: [
            {
              name: "Discovery",
              description: "Initial discovery call",
              order: 1,
              requiredFields: ["amount", "contactId"],
              entryCriteria: [{ field: "leadScore", operator: "GREATER_THAN", value: 50 }],
              exitCriteria: [{ field: "budgetConfirmed", operator: "EQUALS", value: true }],
              validationRules: [{ ruleType: "MIN_AMOUNT", params: { min: 1000 }, errorMessage: "Amount must be >= 1000" }],
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe("Enterprise Software Pipeline");
      expect(res.body.product).toBe("Cloud ERP");
      expect(res.body.region).toBe("North America");
      expect(res.body.businessUnit).toBe("Enterprise");
      expect(res.body.salesMotion).toBe("OUTBOUND");
      expect(res.body.stages).toHaveLength(1);
      expect(res.body.stages[0].name).toBe("Discovery");
      expect(res.body.stages[0].order).toBe(1);
      expect(res.body.stages[0].position).toBe(1);
      expect(res.body.stages[0].requiredFields).toEqual(["amount", "contactId"]);
    });

    it("should allow SALES_HEAD to create a pipeline", async () => {
      mockPrisma.pipeline.create.mockResolvedValue({
        id: "pipe_102",
        organizationId: orgA,
        name: "SMB Self-Serve Pipeline",
        description: null,
        product: "Starter Plan",
        region: "EMEA",
        businessUnit: "SMB",
        salesMotion: "PLG",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        stages: [],
      });

      const res = await request(app)
        .post("/pipelines")
        .set("Authorization", `Bearer ${salesHeadTokenA}`)
        .send({
          name: "SMB Self-Serve Pipeline",
          product: "Starter Plan",
          region: "EMEA",
          businessUnit: "SMB",
          salesMotion: "PLG",
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBe("pipe_102");
    });

    it("should reject pipeline creation by regular USER (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/pipelines")
        .set("Authorization", `Bearer ${memberTokenA}`)
        .send({
          name: "Unauthorized Pipeline",
        });

      expect(res.status).toBe(403);
    });

    it("should reject pipeline creation by VIEWER (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/pipelines")
        .set("Authorization", `Bearer ${viewerTokenA}`)
        .send({
          name: "Viewer Pipeline",
        });

      expect(res.status).toBe(403);
    });

    it("should reject pipeline creation without authentication (401 Unauthorized)", async () => {
      const res = await request(app).post("/pipelines").send({
        name: "Anonymous Pipeline",
      });

      expect(res.status).toBe(401);
    });

    it("should list pipelines with stages and support filtering by product, region, BU, and motion", async () => {
      mockPrisma.pipeline.count.mockResolvedValue(1);
      mockPrisma.pipeline.findMany.mockResolvedValue([
        {
          id: "pipe_101",
          organizationId: orgA,
          name: "Enterprise Pipeline",
          product: "Cloud ERP",
          region: "North America",
          businessUnit: "Enterprise",
          salesMotion: "OUTBOUND",
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          stages: [
            {
              id: "st_1",
              pipelineId: "pipe_101",
              name: "Qualified",
              order: 1,
              requiredFields: ["amount"],
              entryCriteria: [],
              exitCriteria: [],
              validationRules: [],
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
        },
      ]);

      const res = await request(app)
        .get("/pipelines?product=Cloud%20ERP&region=North%20America&businessUnit=Enterprise&salesMotion=OUTBOUND")
        .set("Authorization", `Bearer ${memberTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.pipelines).toHaveLength(1);
      expect(res.body.total).toBe(1);
      expect(res.body.pipelines[0].stages).toHaveLength(1);
      expect(res.body.pipelines[0].stages[0].order).toBe(1);
    });

    it("should get pipeline details by ID", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
        name: "Enterprise Pipeline",
        product: "Cloud ERP",
        region: "North America",
        businessUnit: "Enterprise",
        salesMotion: "OUTBOUND",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        stages: [],
      });

      const res = await request(app)
        .get("/pipelines/pipe_101")
        .set("Authorization", `Bearer ${memberTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe("pipe_101");
      expect(res.body.name).toBe("Enterprise Pipeline");
    });

    it("should allow ADMIN to update pipeline metadata", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
        name: "Enterprise Pipeline",
        isActive: true,
        stages: [],
      });

      mockPrisma.pipeline.update.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
        name: "Enterprise Strategic Pipeline V2",
        description: "Updated description",
        product: "Cloud ERP Suite",
        region: "Global",
        businessUnit: "Strategic Accounts",
        salesMotion: "FIELD",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        stages: [],
      });

      const res = await request(app)
        .patch("/pipelines/pipe_101")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Enterprise Strategic Pipeline V2",
          description: "Updated description",
          product: "Cloud ERP Suite",
          region: "Global",
          businessUnit: "Strategic Accounts",
          salesMotion: "FIELD",
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Enterprise Strategic Pipeline V2");
      expect(res.body.salesMotion).toBe("FIELD");
    });

    it("should allow ADMIN to delete a pipeline when no deals are linked", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
        stages: [],
      });
      mockPrisma.deal.count.mockResolvedValue(0);
      mockPrisma.pipeline.delete.mockResolvedValue({ id: "pipe_101" });

      const res = await request(app)
        .delete("/pipelines/pipe_101")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.id).toBe("pipe_101");
    });

    it("should soft-deactivate a pipeline when active deals are linked", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
        stages: [],
      });
      mockPrisma.deal.count.mockResolvedValue(5);
      mockPrisma.pipeline.update.mockResolvedValue({ id: "pipe_101", isActive: false });

      const res = await request(app)
        .delete("/pipelines/pipe_101")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPrisma.pipeline.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "pipe_101" },
          data: { isActive: false },
        })
      );
    });
  });

  // ==========================================================================
  // 2. STAGE CONFIGURATION & PERSISTENT ORDERING
  // ==========================================================================
  describe("2. Pipeline Stage CRUD & Rules", () => {
    it("should allow ADMIN to create a stage with criteria and validation rules", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findFirst.mockResolvedValueOnce(null); // for order determination
      mockPrisma.pipelineStage.create.mockResolvedValue({
        id: "stage_201",
        pipelineId: "pipe_101",
        name: "Security & Legal Review",
        description: "Security assessment and NDA verification",
        order: 2,
        requiredFields: ["securityContactEmail", "ndaSigned"],
        entryCriteria: [{ field: "proposalAccepted", operator: "EQUALS", value: true }],
        exitCriteria: [{ field: "securityApproved", operator: "EQUALS", value: true }],
        validationRules: [{ ruleType: "REQUIRED_IF", params: { ifField: "isEnterprise" }, errorMessage: "Security review mandatory for enterprise" }],
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .post("/pipelines/pipe_101/stages")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Security & Legal Review",
          description: "Security assessment and NDA verification",
          order: 2,
          requiredFields: ["securityContactEmail", "ndaSigned"],
          entryCriteria: [{ field: "proposalAccepted", operator: "EQUALS", value: true }],
          exitCriteria: [{ field: "securityApproved", operator: "EQUALS", value: true }],
          validationRules: [{ ruleType: "REQUIRED_IF", params: { ifField: "isEnterprise" }, errorMessage: "Security review mandatory for enterprise" }],
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBe("stage_201");
      expect(res.body.order).toBe(2);
      expect(res.body.position).toBe(2);
      expect(res.body.requiredFields).toEqual(["securityContactEmail", "ndaSigned"]);
      expect(res.body.entryCriteria).toHaveLength(1);
      expect(res.body.exitCriteria).toHaveLength(1);
      expect(res.body.validationRules).toHaveLength(1);
    });

    it("should auto-increment order if order is omitted", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findFirst.mockResolvedValue({ order: 3 }); // max order is 3
      mockPrisma.pipelineStage.create.mockImplementation(({ data }: any) => {
        return Promise.resolve({
          ...data,
          id: "stage_202",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      });

      const res = await request(app)
        .post("/pipelines/pipe_101/stages")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Closing Stage",
        });

      expect(res.status).toBe(201);
      expect(res.body.order).toBe(4);
    });

    it("should list stages in persistent order", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findMany.mockResolvedValue([
        {
          id: "st_1",
          pipelineId: "pipe_101",
          name: "Stage 1: Lead",
          order: 1,
          requiredFields: [],
          entryCriteria: [],
          exitCriteria: [],
          validationRules: [],
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "st_2",
          pipelineId: "pipe_101",
          name: "Stage 2: Demo",
          order: 2,
          requiredFields: [],
          entryCriteria: [],
          exitCriteria: [],
          validationRules: [],
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

      const res = await request(app)
        .get("/pipelines/pipe_101/stages")
        .set("Authorization", `Bearer ${memberTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0].order).toBe(1);
      expect(res.body[1].order).toBe(2);
    });

    it("should get stage details by ID", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findFirst.mockResolvedValue({
        id: "stage_201",
        pipelineId: "pipe_101",
        name: "Security Review",
        order: 2,
        requiredFields: ["ndaSigned"],
        entryCriteria: [],
        exitCriteria: [],
        validationRules: [],
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .get("/pipelines/pipe_101/stages/stage_201")
        .set("Authorization", `Bearer ${memberTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe("stage_201");
      expect(res.body.requiredFields).toEqual(["ndaSigned"]);
    });

    it("should allow ADMIN to update stage metadata and rules", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findFirst.mockResolvedValue({
        id: "stage_201",
        pipelineId: "pipe_101",
        order: 2,
      });
      mockPrisma.pipelineStage.update.mockResolvedValue({
        id: "stage_201",
        pipelineId: "pipe_101",
        name: "Security & Compliance Review (Updated)",
        order: 2,
        requiredFields: ["soc2ReportDelivered", "ndaSigned"],
        entryCriteria: [],
        exitCriteria: [],
        validationRules: [],
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .patch("/pipelines/pipe_101/stages/stage_201")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Security & Compliance Review (Updated)",
          requiredFields: ["soc2ReportDelivered", "ndaSigned"],
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Security & Compliance Review (Updated)");
      expect(res.body.requiredFields).toEqual(["soc2ReportDelivered", "ndaSigned"]);
    });

    it("should allow ADMIN to delete a stage and re-index remaining stages", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findFirst.mockResolvedValue({
        id: "stage_201",
        pipelineId: "pipe_101",
        order: 2,
      });
      mockPrisma.pipelineStage.delete.mockResolvedValue({ id: "stage_201" });
      mockPrisma.pipelineStage.findMany.mockResolvedValue([
        { id: "stage_1", order: 1 },
        { id: "stage_3", order: 3 }, // needs re-indexing to 2
      ]);
      mockPrisma.pipelineStage.update.mockResolvedValue({});

      const res = await request(app)
        .delete("/pipelines/pipe_101/stages/stage_201")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPrisma.pipelineStage.delete).toHaveBeenCalledWith({
        where: { id: "stage_201" },
      });
      expect(mockPrisma.pipelineStage.update).toHaveBeenCalledWith({
        where: { id: "stage_3" },
        data: { order: 2 },
      });
    });
  });

  // ==========================================================================
  // 3. PERSISTENT REORDERING & TRANSACTIONAL INTEGRITY
  // ==========================================================================
  describe("3. Stage Ordering & Reordering", () => {
    it("should reorder stages atomically via stageOrders array", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findMany
        .mockResolvedValueOnce([
          { id: "st_A", order: 1 },
          { id: "st_B", order: 2 },
          { id: "st_C", order: 3 },
        ])
        .mockResolvedValueOnce([
          // returned on listStages after update
          { id: "st_B", order: 1, name: "Stage B", requiredFields: [], entryCriteria: [], exitCriteria: [], validationRules: [], isActive: true, createdAt: new Date(), updatedAt: new Date() },
          { id: "st_C", order: 2, name: "Stage C", requiredFields: [], entryCriteria: [], exitCriteria: [], validationRules: [], isActive: true, createdAt: new Date(), updatedAt: new Date() },
          { id: "st_A", order: 3, name: "Stage A", requiredFields: [], entryCriteria: [], exitCriteria: [], validationRules: [], isActive: true, createdAt: new Date(), updatedAt: new Date() },
        ]);

      mockPrisma.pipelineStage.update.mockResolvedValue({});

      const res = await request(app)
        .patch("/pipelines/pipe_101/stages/reorder")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          stageOrders: [
            { stageId: "st_B", order: 1 },
            { stageId: "st_C", order: 2 },
            { stageId: "st_A", order: 3 },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(3);
      expect(res.body[0].id).toBe("st_B");
      expect(res.body[0].order).toBe(1);
      expect(res.body[1].id).toBe("st_C");
      expect(res.body[1].order).toBe(2);
      expect(res.body[2].id).toBe("st_A");
      expect(res.body[2].order).toBe(3);
    });

    it("should reorder stages via ordered stageIds array", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findMany
        .mockResolvedValueOnce([
          { id: "st_1", order: 1 },
          { id: "st_2", order: 2 },
        ])
        .mockResolvedValueOnce([
          { id: "st_2", order: 1, name: "Stage 2", requiredFields: [], entryCriteria: [], exitCriteria: [], validationRules: [], isActive: true, createdAt: new Date(), updatedAt: new Date() },
          { id: "st_1", order: 2, name: "Stage 1", requiredFields: [], entryCriteria: [], exitCriteria: [], validationRules: [], isActive: true, createdAt: new Date(), updatedAt: new Date() },
        ]);

      const res = await request(app)
        .patch("/pipelines/pipe_101/stages/reorder")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          stageIds: ["st_2", "st_1"],
        });

      expect(res.status).toBe(200);
      expect(res.body[0].id).toBe("st_2");
      expect(res.body[0].order).toBe(1);
      expect(res.body[1].id).toBe("st_1");
      expect(res.body[1].order).toBe(2);
    });

    it("should reject reordering with duplicate positions (400 Bad Request)", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findMany.mockResolvedValue([
        { id: "st_A", order: 1 },
        { id: "st_B", order: 2 },
      ]);

      const res = await request(app)
        .patch("/pipelines/pipe_101/stages/reorder")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          stageOrders: [
            { stageId: "st_A", order: 1 },
            { stageId: "st_B", order: 1 }, // conflict: duplicate order
          ],
        });

      expect(res.status).toBe(400);
    });

    it("should reject reordering with invalid/unrecognized stage IDs (400 Bad Request)", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue({
        id: "pipe_101",
        organizationId: orgA,
      });
      mockPrisma.pipelineStage.findMany.mockResolvedValue([
        { id: "st_A", order: 1 },
      ]);

      const res = await request(app)
        .patch("/pipelines/pipe_101/stages/reorder")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          stageOrders: [
            { stageId: "st_UNKNOWN", order: 1 },
          ],
        });

      expect(res.status).toBe(400);
    });
  });

  // ==========================================================================
  // 4. MULTI-TENANT ORGANIZATION ISOLATION
  // ==========================================================================
  describe("4. Multi-Tenant Organization Isolation", () => {
    it("should reject Organization B from accessing Organization A's pipeline (404 Not Found)", async () => {
      // Pipeline belongs to orgA; query from orgB returns null
      mockPrisma.pipeline.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get("/pipelines/pipe_org_a")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should reject Organization B from updating Organization A's pipeline (404 Not Found)", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .patch("/pipelines/pipe_org_a")
        .set("Authorization", `Bearer ${adminTokenB}`)
        .send({
          name: "Hacked Pipeline Name",
        });

      expect(res.status).toBe(404);
    });

    it("should reject Organization B from deleting Organization A's pipeline (404 Not Found)", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .delete("/pipelines/pipe_org_a")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should reject Organization B from listing Organization A's stages (404 Not Found)", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get("/pipelines/pipe_org_a/stages")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should reject Organization B from adding stages to Organization A's pipeline (404 Not Found)", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .post("/pipelines/pipe_org_a/stages")
        .set("Authorization", `Bearer ${adminTokenB}`)
        .send({
          name: "Malicious Stage",
        });

      expect(res.status).toBe(404);
    });

    it("should reject Organization B from reordering Organization A's stages (404 Not Found)", async () => {
      mockPrisma.pipeline.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .patch("/pipelines/pipe_org_a/stages/reorder")
        .set("Authorization", `Bearer ${adminTokenB}`)
        .send({
          stageIds: ["stage_1", "stage_2"],
        });

      expect(res.status).toBe(404);
    });
  });

  // ==========================================================================
  // 5. INPUT VALIDATION & CONSTRAINTS
  // ==========================================================================
  describe("5. Input Validation", () => {
    it("should reject pipeline creation with empty name (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/pipelines")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "",
        });

      expect(res.status).toBe(400);
    });

    it("should reject stage creation with empty name (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/pipelines/pipe_101/stages")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "",
        });

      expect(res.status).toBe(400);
    });

    it("should reject stage creation with invalid criterion operator (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/pipelines/pipe_101/stages")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Discovery",
          entryCriteria: [
            { field: "leadScore", operator: "INVALID_OPERATOR", value: 100 },
          ],
        });

      expect(res.status).toBe(400);
    });

    it("should reject stage reorder with empty payload (400 Bad Request)", async () => {
      const res = await request(app)
        .patch("/pipelines/pipe_101/stages/reorder")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({});

      expect(res.status).toBe(400);
    });
  });

  // ==========================================================================
  // 6. SWAGGER / OPENAPI DOCUMENTATION AUDIT
  // ==========================================================================
  describe("6. Swagger / OpenAPI Documentation", () => {
    it("should document /pipelines and /pipelines/{pipelineId}/stages endpoints in openApiSpec", () => {
      const spec = openApiSpec as any;
      expect(spec).toBeDefined();
      expect(spec.paths).toBeDefined();

      const paths = Object.keys(spec.paths);
      expect(paths).toContain("/pipelines");
      expect(paths).toContain("/pipelines/{id}");
      expect(paths).toContain("/pipelines/{pipelineId}/stages");
      expect(paths).toContain("/pipelines/{pipelineId}/stages/{stageId}");
      expect(paths).toContain("/pipelines/{pipelineId}/stages/reorder");

      // Verify POST /pipelines has Pipelines tag and bearerAuth security
      const postPipelines = spec.paths["/pipelines"].post;
      expect(postPipelines.tags).toContain("Pipelines");
      expect(postPipelines.security).toEqual([{ bearerAuth: [] }]);
    });
  });
});

