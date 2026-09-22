import request from "supertest";
import app from "../app";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import { openApiSpec } from "../docs/swagger";
import { EnterpriseOpportunityService } from "../services/enterpriseOpportunity/enterpriseOpportunity.service";
import { ManagerInspectionService } from "../services/managerInspection/managerInspection.service";
import { DealSummaryService } from "../services/managerInspection/dealSummary.service";
import { NbaEngineService } from "../services/managerInspection/nbaEngine.service";

describe("BE-2 Day 5 & Day 6: Enterprise Opportunities, Manager Inspection & NBA Test Suite", () => {
  const orgA = "org_enterprise_alpha";
  const orgB = "org_enterprise_beta";

  const adminTokenA = signAccessToken({
    userId: "usr_admin_a",
    role: "ADMIN",
    organizationId: orgA,
  });

  const managerTokenA = signAccessToken({
    userId: "usr_manager_a",
    role: "MANAGER",
    organizationId: orgA,
  });

  const userTokenA = signAccessToken({
    userId: "usr_member_a",
    role: "USER",
    organizationId: orgA,
  });

  const viewerTokenA = signAccessToken({
    userId: "usr_viewer_a",
    role: "VIEWER",
    organizationId: orgA,
  });

  const adminTokenB = signAccessToken({
    userId: "usr_admin_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  // Mock stores
  let mockDeals: any[] = [];
  let mockLegalEntities: any[] = [];
  let mockProducts: any[] = [];
  let mockSubscriptions: any[] = [];
  let mockSharedOwners: any[] = [];
  let mockNbaProposals: any[] = [];
  let mockActivities: any[] = [];
  let mockUsers: any[] = [];

  beforeEach(() => {
    mockUsers = [
      { id: "usr_admin_a", name: "Admin A", email: "admin@a.com", organizationId: orgA },
      { id: "usr_manager_a", name: "Manager A", email: "manager@a.com", organizationId: orgA },
      { id: "usr_member_a", name: "Member A", email: "member@a.com", organizationId: orgA },
      { id: "usr_overlay_a", name: "Overlay A", email: "overlay@a.com", organizationId: orgA },
      { id: "usr_admin_b", name: "Admin B", email: "admin@b.com", organizationId: orgB },
    ];

    mockLegalEntities = [
      {
        id: "le_uk_1",
        organizationId: orgA,
        name: "Zyoris UK Ltd",
        code: "ZYORIS_UK",
        country: "GB",
        isActive: true,
      },
      {
        id: "le_eu_inactive",
        organizationId: orgA,
        name: "Zyoris Germany GmbH",
        code: "ZYORIS_DE",
        country: "DE",
        isActive: false, // Inactive
      },
      {
        id: "le_b_1",
        organizationId: orgB,
        name: "Beta Holdings Corp",
        code: "BETA_CORP",
        country: "US",
        isActive: true,
      },
    ];

    mockProducts = [
      {
        id: "prod_cloud_1",
        organizationId: orgA,
        name: "Enterprise Revenue Cloud",
        sku: "PROD-ERC-01",
        isActive: true,
      },
      {
        id: "prod_beta_1",
        organizationId: orgB,
        name: "Beta Product",
        sku: "BETA-01",
        isActive: true,
      },
    ];

    mockSubscriptions = [
      {
        id: "sub_existing_1",
        organizationId: orgA,
        customerId: "cust_1",
        status: "active",
        startDate: new Date("2025-01-01"),
        endDate: new Date("2026-01-01"),
      },
      {
        id: "sub_beta_1",
        organizationId: orgB,
        status: "active",
      },
    ];

    mockSharedOwners = [];
    mockNbaProposals = [];
    mockActivities = [];

    mockDeals = [
      // Deal 1: Critical Risk Enterprise Deal in EMEA (Slipped, Stalled, High Risk)
      {
        id: "deal_ent_1",
        organizationId: orgA,
        name: "Global Bank Core Banking Expansion",
        stage: "HOT",
        amount: 250000,
        currency: "USD",
        opportunityType: "EXPANSION",
        region: "EMEA",
        legalEntityId: "le_uk_1",
        channelType: "RESELLER",
        partnerId: "partner_accenture",
        partnerName: "Accenture Digital",
        partnerSplitPercentage: 20.0,
        parentSubscriptionId: "sub_existing_1",
        productId: "prod_cloud_1",
        closeDate: new Date("2026-09-01T00:00:00Z"), // Expired in past (Slipped)
        createdAt: new Date("2026-06-01T00:00:00Z"),
        updatedAt: new Date("2026-09-15T00:00:00Z"),
        assignedToId: "usr_member_a",
        assignedTo: { id: "usr_member_a", name: "Member A", email: "member@a.com" },
        health: {
          score: 35.0,
          status: "CRITICAL",
          calculatedAt: new Date("2026-09-18T10:00:00Z"),
        },
        risks: [
          {
            id: "risk_1",
            dealId: "deal_ent_1",
            riskType: "MISSING_DECISION_MAKER",
            severity: "HIGH",
            reason: "No executive economic buyer identified.",
            detector: "MISSING_DECISION_MAKER",
            isActive: true,
            detectedAt: new Date("2026-09-10T00:00:00Z"),
          },
          {
            id: "risk_2",
            dealId: "deal_ent_1",
            riskType: "PRICING_ISSUE",
            severity: "HIGH",
            reason: "Prospect requested 40% discount concession.",
            detector: "PRICING_ISSUE",
            isActive: true,
            detectedAt: new Date("2026-09-12T00:00:00Z"),
          },
        ],
        activities: [
          {
            id: "act_1",
            dealId: "deal_ent_1",
            type: "STAGE_CHANGE",
            oldStage: "WARM",
            newStage: "HOT",
            createdAt: new Date("2026-08-01T00:00:00Z"), // >30 days in HOT (Stalled)
          },
        ],
        snapshots: [],
        sharedOwners: [
          {
            id: "so_1",
            dealId: "deal_ent_1",
            userId: "usr_overlay_a",
            role: "SOLUTIONS_ARCHITECT",
            splitPercentage: 30.0,
            user: { id: "usr_overlay_a", name: "Overlay A", email: "overlay@a.com" },
          },
        ],
      },
      // Deal 2: Healthy Renewal Deal
      {
        id: "deal_ent_2",
        organizationId: orgA,
        name: "Acme Corp Annual SaaS Renewal",
        stage: "WARM",
        amount: 80000,
        currency: "USD",
        opportunityType: "RENEWAL",
        region: "US",
        channelType: "DIRECT",
        partnerSplitPercentage: 0,
        parentSubscriptionId: "sub_existing_1",
        productId: "prod_cloud_1",
        closeDate: new Date("2026-11-30T00:00:00Z"),
        createdAt: new Date("2026-08-15T00:00:00Z"),
        updatedAt: new Date("2026-09-16T00:00:00Z"),
        assignedToId: "usr_member_a",
        assignedTo: { id: "usr_member_a", name: "Member A", email: "member@a.com" },
        health: {
          score: 85.0,
          status: "HEALTHY",
          calculatedAt: new Date("2026-09-18T10:00:00Z"),
        },
        risks: [],
        activities: [
          {
            id: "act_2",
            dealId: "deal_ent_2",
            type: "STAGE_CHANGE",
            oldStage: "NEW",
            newStage: "WARM",
            createdAt: new Date("2026-09-10T00:00:00Z"),
          },
        ],
        snapshots: [],
        sharedOwners: [],
      },
    ];

    // Spy on prisma models
    jest.spyOn((prisma as any).user, "findUnique").mockImplementation(async (args: any) => {
      const id = args?.where?.id;
      const user = mockUsers.find((u) => u.id === id);
      if (user) {
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          isActive: true,
          isSuspended: false,
          organizationId: user.organizationId,
        };
      }
      return null;
    });

    jest.spyOn((prisma as any).deal, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockDeals.find((d) => {
          if (where.id && d.id !== where.id) return false;
          if (where.organizationId && d.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).deal, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockDeals.filter((d) => {
        if (where.organizationId && d.organizationId !== where.organizationId) return false;
        if (where.stage?.notIn && where.stage.notIn.includes(d.stage)) return false;
        if (where.stage && typeof where.stage === "string" && d.stage !== where.stage) return false;
        if (where.opportunityType && d.opportunityType !== where.opportunityType) return false;
        if (where.region && d.region !== where.region) return false;
        if (where.channelType && d.channelType !== where.channelType) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).deal, "count").mockImplementation(async (args: any) => {
      const deals = await (prisma.deal.findMany as any)(args);
      return deals.length;
    });

    jest.spyOn((prisma as any).deal, "create").mockImplementation(async (args: any) => {
      const newDeal = {
        id: `deal_mock_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
        health: null,
        risks: [],
        activities: [],
        snapshots: [],
        sharedOwners: [],
      };
      mockDeals.push(newDeal);
      return newDeal;
    });

    jest.spyOn((prisma as any).deal, "update").mockImplementation(async (args: any) => {
      const index = mockDeals.findIndex((d) => d.id === args.where.id);
      if (index === -1) throw new Error("Deal not found");
      mockDeals[index] = {
        ...mockDeals[index],
        ...args.data,
        updatedAt: new Date(),
      };
      return mockDeals[index];
    });

    jest.spyOn((prisma as any), "$transaction").mockImplementation(async (cb: any) => {
      return cb(prisma);
    });

    jest.spyOn((prisma as any).user, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockUsers.filter((u) => {
        if (where.organizationId && u.organizationId !== where.organizationId) return false;
        if (where.id?.in && !where.id.in.includes(u.id)) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).user, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockUsers.find((u) => {
          if (where.id && u.id !== where.id) return false;
          if (where.organizationId && u.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).legalEntity, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockLegalEntities.find((le) => {
          if (where.id && le.id !== where.id) return false;
          if (where.organizationId && le.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).product, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockProducts.find((p) => {
          if (where.id && p.id !== where.id) return false;
          if (where.organizationId && p.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).subscription, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockSubscriptions.find((s) => {
          if (where.id && s.id !== where.id) return false;
          if (where.organizationId && s.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).dealSharedOwner, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockSharedOwners.filter((so) => {
        if (where.dealId && so.dealId !== where.dealId) return false;
        if (where.organizationId && so.organizationId !== where.organizationId) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).dealSharedOwner, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockSharedOwners.find((so) => {
          if (where.id && so.id !== where.id) return false;
          if (where.dealId && so.dealId !== where.dealId) return false;
          if (where.organizationId && so.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).dealSharedOwner, "create").mockImplementation(async (args: any) => {
      const user = mockUsers.find((u) => u.id === args.data.userId);
      const record = {
        id: `so_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        user: user ? { id: user.id, name: user.name, email: user.email } : null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockSharedOwners.push(record);
      return record;
    });

    jest.spyOn((prisma as any).dealSharedOwner, "update").mockImplementation(async (args: any) => {
      const index = mockSharedOwners.findIndex((so) => so.id === args.where.id);
      if (index === -1) throw new Error("Shared owner not found");
      mockSharedOwners[index] = {
        ...mockSharedOwners[index],
        ...args.data,
        updatedAt: new Date(),
      };
      return mockSharedOwners[index];
    });

    jest.spyOn((prisma as any).dealSharedOwner, "delete").mockImplementation(async (args: any) => {
      const index = mockSharedOwners.findIndex((so) => so.id === args.where.id);
      if (index !== -1) mockSharedOwners.splice(index, 1);
      return { id: args.where.id };
    });

    jest.spyOn((prisma as any).dealSharedOwner, "deleteMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      mockSharedOwners = mockSharedOwners.filter(
        (so) => !(so.dealId === where.dealId && so.organizationId === where.organizationId)
      );
      return { count: 1 };
    });

    jest.spyOn((prisma as any).dealNbaProposal, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockNbaProposals.filter((p) => {
        if (where.dealId && p.dealId !== where.dealId) return false;
        if (where.organizationId && p.organizationId !== where.organizationId) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).dealNbaProposal, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockNbaProposals.find((p) => {
          if (where.id && p.id !== where.id) return false;
          if (where.dealId && p.dealId !== where.dealId) return false;
          if (where.organizationId && p.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).dealNbaProposal, "create").mockImplementation(async (args: any) => {
      const record = {
        id: `prop_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockNbaProposals.push(record);
      return record;
    });

    jest.spyOn((prisma as any).dealNbaProposal, "update").mockImplementation(async (args: any) => {
      const index = mockNbaProposals.findIndex((p) => p.id === args.where.id);
      if (index === -1) throw new Error("Proposal not found");
      mockNbaProposals[index] = {
        ...mockNbaProposals[index],
        ...args.data,
        updatedAt: new Date(),
      };
      return mockNbaProposals[index];
    });

    jest.spyOn((prisma as any).dealActivity, "create").mockImplementation(async (args: any) => {
      const act = {
        id: `act_${Date.now()}`,
        ...args.data,
        createdAt: new Date(),
      };
      mockActivities.push(act);
      return act as any;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ==========================================================================
  // 1. DAY 5: ENTERPRISE OPPORTUNITY TYPES & ATTRIBUTION
  // ==========================================================================
  describe("1. Day 5: Enterprise Opportunity Types & Attribution", () => {
    it("should create deals with all 5 opportunity types (NEW_BUSINESS, RENEWAL, EXPANSION, CROSS_SELL, UPSELL)", async () => {
      const oppTypes = ["NEW_BUSINESS", "RENEWAL", "EXPANSION", "CROSS_SELL", "UPSELL"] as const;

      for (const oppType of oppTypes) {
        const res = await request(app)
          .post("/api/deals/create")
          .set("Authorization", `Bearer ${adminTokenA}`)
          .send({
            name: `Test ${oppType} Opportunity`,
            amount: 50000,
            stage: "NEW",
            opportunityType: oppType,
          });

        expect(res.status).toBe(201);
        expect(res.body.opportunityType).toBe(oppType);
      }
    });

    it("should filter deals by opportunityType in get-deals", async () => {
      const res = await request(app)
        .get("/api/deals/get-deals?opportunityType=EXPANSION")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].opportunityType).toBe("EXPANSION");
    });

    it("should require a legal entity when region mandates one (e.g. EMEA)", async () => {
      const res = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "EMEA Financial Enterprise Deal",
          amount: 100000,
          stage: "NEW",
          region: "EMEA",
          // missing legalEntityId
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('require a registered legal entity');
    });

    it("should succeed in creating deal when valid legal entity is provided for EMEA", async () => {
      const res = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "EMEA Financial Enterprise Deal",
          amount: 100000,
          stage: "NEW",
          region: "EMEA",
          legalEntityId: "le_uk_1",
        });

      expect(res.status).toBe(201);
      expect(res.body.region).toBe("EMEA");
      expect(res.body.legalEntityId).toBe("le_uk_1");
    });

    it("should reject inactive legal entity", async () => {
      const res = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Germany Enterprise Deal",
          amount: 100000,
          stage: "NEW",
          legalEntityId: "le_eu_inactive",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("inactive and cannot be assigned");
    });

    it("should reject cross-tenant legal entity from Organization B", async () => {
      const res = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Cross Tenant Deal",
          amount: 100000,
          stage: "NEW",
          legalEntityId: "le_b_1",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Invalid or inaccessible legal entity");
    });

    it("should validate parent subscription and product relationships", async () => {
      // Valid parent subscription and product
      const validRes = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Expansion Deal with Valid Parent",
          amount: 60000,
          stage: "NEW",
          opportunityType: "EXPANSION",
          parentSubscriptionId: "sub_existing_1",
          productId: "prod_cloud_1",
        });

      expect(validRes.status).toBe(201);
      expect(validRes.body.parentSubscriptionId).toBe("sub_existing_1");
      expect(validRes.body.productId).toBe("prod_cloud_1");

      // Invalid cross-tenant product
      const invalidProductRes = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Invalid Product Deal",
          amount: 60000,
          stage: "NEW",
          productId: "prod_beta_1", // belongs to orgB
        });

      expect(invalidProductRes.status).toBe(400);
      expect(invalidProductRes.body.message).toContain("Invalid or inaccessible product");
    });

    it("should persist partner channel attribution and validate split percentage", async () => {
      // Valid partner attribution
      const validRes = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Partner Influenced Deal",
          amount: 120000,
          stage: "NEW",
          channelType: "RESELLER",
          partnerName: "Tech Mahindra",
          partnerSplitPercentage: 25.0,
        });

      expect(validRes.status).toBe(201);
      expect(validRes.body.channelType).toBe("RESELLER");
      expect(validRes.body.partnerSplitPercentage).toBe(25.0);

      // Invalid split percentage > 100%
      const invalidRes = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Invalid Partner Split",
          amount: 50000,
          stage: "NEW",
          partnerSplitPercentage: 110.0,
        });

      expect(invalidRes.status).toBe(400);
    });
  });

  // ==========================================================================
  // 2. DAY 5: SHARED OWNERSHIP MANAGEMENT
  // ==========================================================================
  describe("2. Day 5: Shared Ownership Management", () => {
    it("should persist shared owners upon deal creation and reject splits exceeding 100%", async () => {
      // Split total = 20% (partner) + 40% (overlay) + 30% (manager) = 90% <= 100%
      const validRes = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Co-Owned Opportunity",
          amount: 150000,
          stage: "NEW",
          partnerSplitPercentage: 20.0,
          sharedOwners: [
            { userId: "usr_overlay_a", role: "SOLUTIONS_ARCHITECT", splitPercentage: 40.0 },
            { userId: "usr_manager_a", role: "SALES_LEAD", splitPercentage: 30.0 },
          ],
        });

      expect(validRes.status).toBe(201);
      expect(validRes.body.sharedOwners.length).toBe(2);

      // Split total = 20% (partner) + 50% + 40% = 110% > 100%
      const overSplitRes = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Over-allocated Opportunity",
          amount: 150000,
          stage: "NEW",
          partnerSplitPercentage: 20.0,
          sharedOwners: [
            { userId: "usr_overlay_a", splitPercentage: 50.0 },
            { userId: "usr_manager_a", splitPercentage: 40.0 },
          ],
        });

      expect(overSplitRes.status).toBe(400);
      expect(overSplitRes.body.message).toContain("exceeds the 100% threshold");
    });

    it("should reject shared owners from a different organization", async () => {
      const res = await request(app)
        .post("/api/deals/create")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          name: "Cross Org Shared Owner Deal",
          amount: 100000,
          stage: "NEW",
          sharedOwners: [{ userId: "usr_admin_b", splitPercentage: 20.0 }],
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("do not belong to this organization");
    });

    it("should support managing shared owners via /deals/:id/shared-owners endpoints", async () => {
      // 1. Add shared owner
      const addRes = await request(app)
        .post("/api/deals/deal_ent_1/shared-owners")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({
          userId: "usr_manager_a",
          role: "CO_OWNER",
          splitPercentage: 25.0,
        });

      expect(addRes.status).toBe(200);
      expect(addRes.body.userId).toBe("usr_manager_a");
      expect(addRes.body.splitPercentage).toBe(25.0);

      // 2. List shared owners
      const listRes = await request(app)
        .get("/api/deals/deal_ent_1/shared-owners")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.dealId).toBe("deal_ent_1");
      expect(listRes.body.sharedOwners.length).toBeGreaterThanOrEqual(1);

      // 3. Remove shared owner
      const removeRes = await request(app)
        .delete(`/api/deals/deal_ent_1/shared-owners/${addRes.body.id}`)
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(removeRes.status).toBe(200);
      expect(removeRes.body.success).toBe(true);
    });
  });

  // ==========================================================================
  // 3. DAY 6: RISK-PRIORITIZED MANAGER INSPECTION QUEUE
  // ==========================================================================
  describe("3. Day 6: Manager Inspection Queue", () => {
    it("should return inspection queue sorted with high-risk, slipped deals prioritized first", async () => {
      const res = await request(app)
        .get("/api/deals/manager-inspection")
        .set("Authorization", `Bearer ${managerTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.organizationId).toBe(orgA);
      expect(res.body.deals.length).toBe(2);

      // Deal 1 (critical health, 2 high risks, slipped, stalled) should rank higher than Deal 2 (healthy)
      const firstDeal = res.body.deals[0];
      const secondDeal = res.body.deals[1];

      expect(firstDeal.id).toBe("deal_ent_1");
      expect(firstDeal.healthStatus).toBe("CRITICAL");
      expect(firstDeal.isSlipped).toBe(true);
      expect(firstDeal.priorityRank).toBeGreaterThan(secondDeal.priorityRank);

      // Verify portfolio metrics
      expect(res.body.portfolioMetrics.criticalRiskDealsCount).toBe(1);
      expect(res.body.portfolioMetrics.slippedDealsCount).toBe(1);
      expect(res.body.portfolioMetrics.totalPipelineValue).toBe(330000);
    });

    it("should filter manager inspection queue by riskSeverity and minScore", async () => {
      const filterRes = await request(app)
        .get("/api/deals/manager-inspection?riskSeverity=HIGH")
        .set("Authorization", `Bearer ${managerTokenA}`);

      expect(filterRes.status).toBe(200);
      expect(filterRes.body.deals.length).toBe(1);
      expect(filterRes.body.deals[0].id).toBe("deal_ent_1");
    });
  });

  // ==========================================================================
  // 4. DAY 6: AUTOMATED DEAL & PIPELINE EXECUTIVE SUMMARIES
  // ==========================================================================
  describe("4. Day 6: Automated Deal & Pipeline Summaries", () => {
    it("should generate timestamped executive deal summary with signals, active risks, and next best actions", async () => {
      const res = await request(app)
        .get("/api/deals/deal_ent_1/manager-summary")
        .set("Authorization", `Bearer ${managerTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.dealId).toBe("deal_ent_1");
      expect(res.body.executiveNarrative).toContain("Global Bank Core Banking Expansion");
      expect(res.body.generatedAt).toBeDefined();
      expect(res.body.evidenceTimestamp).toBeDefined();
      expect(res.body.keySignals.healthStatus).toBe("CRITICAL");
      expect(res.body.keySignals.isSlipped).toBe(true);
      expect(res.body.activeRisks.length).toBe(2);
      expect(res.body.nextBestActions.length).toBeGreaterThanOrEqual(2);
    });

    it("should generate timestamped executive pipeline summary with health distribution and risk drivers", async () => {
      const res = await request(app)
        .get("/api/deals/pipeline-summary")
        .set("Authorization", `Bearer ${managerTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.organizationId).toBe(orgA);
      expect(res.body.totalDeals).toBe(2);
      expect(res.body.totalPipelineValue).toBe(330000);
      expect(res.body.healthDistribution.criticalCount).toBe(1);
      expect(res.body.healthDistribution.healthyCount).toBe(1);
      expect(res.body.opportunityTypeBreakdown.EXPANSION.count).toBe(1);
      expect(res.body.opportunityTypeBreakdown.RENEWAL.count).toBe(1);
      expect(res.body.executiveOverview).toBeDefined();
      expect(res.body.generatedAt).toBeDefined();
    });
  });

  // ==========================================================================
  // 5. DAY 6: NEXT BEST ACTION (NBA) DECISIONING & DUPLICATE PROTECTION
  // ==========================================================================
  describe("5. Day 6: NBA Proposals & Duplicate Execution Protection", () => {
    let proposalId: string;

    beforeEach(async () => {
      // Generate proposals for deal_ent_1
      const proposals = await NbaEngineService.generateProposalsForDeal("deal_ent_1", orgA);
      proposalId = proposals[0].id;
    });

    it("should generate proposals containing rationale and evidence references", async () => {
      const proposals = await NbaEngineService.generateProposalsForDeal("deal_ent_1", orgA);
      expect(proposals.length).toBeGreaterThan(0);

      const prop = proposals[0];
      expect(prop.title).toBeDefined();
      expect(prop.rationale).toBeDefined();
      expect(prop.evidenceReferences.length).toBeGreaterThan(0);
      expect(prop.status).toBe("PENDING");
    });

    it("should accept an NBA proposal and hand off to automation with execution tracking", async () => {
      const res = await request(app)
        .post(`/api/deals/nba-proposals/${proposalId}/decision`)
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({
          action: "ACCEPT",
          notes: "Approved by Sales Manager. Multi-threading meeting requested.",
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe("ACCEPTED");
      expect(res.body.decidedById).toBe("usr_manager_a");
      expect(res.body.decidedAt).toBeDefined();
      expect(res.body.executionId).toMatch(/^exec_/);
      expect(res.body.executedAt).toBeDefined();

      // Verify activity handoff was logged
      expect(mockActivities.some((a) => a.message.includes("Next Best Action"))).toBe(true);
    });

    it("should PREVENT DUPLICATE EXECUTION when attempting to accept an already decided proposal", async () => {
      // 1. First accept succeeds
      const firstRes = await request(app)
        .post(`/api/deals/nba-proposals/${proposalId}/decision`)
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({ action: "ACCEPT", notes: "First accept" });

      expect(firstRes.status).toBe(200);
      expect(firstRes.body.status).toBe("ACCEPTED");

      // 2. Second accept must be REJECTED with duplicate execution protection (400 Bad Request)
      const secondRes = await request(app)
        .post(`/api/deals/nba-proposals/${proposalId}/decision`)
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({ action: "ACCEPT", notes: "Duplicate second accept attempt" });

      expect(secondRes.status).toBe(400);
      expect(secondRes.body.message).toContain("already been accepted");
    });

    it("should support rejecting an NBA proposal", async () => {
      const res = await request(app)
        .post(`/api/deals/nba-proposals/${proposalId}/decision`)
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({
          action: "REJECT",
          notes: "Declined: customer does not want executive outreach at this time.",
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe("REJECTED");
      expect(res.body.decidedById).toBe("usr_manager_a");
      expect(res.body.decisionNotes).toContain("Declined");
    });
  });

  // ==========================================================================
  // 6. MULTI-TENANT SECURITY & RBAC
  // ==========================================================================
  describe("6. Multi-Tenant Security & Organization Isolation", () => {
    it("should reject unauthenticated requests with 401 Unauthorized", async () => {
      const res = await request(app).get("/api/deals/manager-inspection");
      expect(res.status).toBe(401);
    });

    it("should prevent Organization B from accessing Organization A's deal manager summary (404 Not Found)", async () => {
      const res = await request(app)
        .get("/api/deals/deal_ent_1/manager-summary")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should prevent Organization B from deciding Organization A's NBA proposal (404 Not Found)", async () => {
      const proposals = await NbaEngineService.generateProposalsForDeal("deal_ent_1", orgA);
      const propId = proposals[0].id;

      const res = await request(app)
        .post(`/api/deals/nba-proposals/${propId}/decision`)
        .set("Authorization", `Bearer ${adminTokenB}`)
        .send({ action: "ACCEPT" });

      expect(res.status).toBe(404);
    });

    it("should isolate Organization B from seeing Organization A deals in manager inspection queue", async () => {
      const res = await request(app)
        .get("/api/deals/manager-inspection")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(200);
      expect(res.body.organizationId).toBe(orgB);
      expect(res.body.deals.length).toBe(0); // Zero deals from Org A leaked
    });
  });

  // ==========================================================================
  // 7. SWAGGER / OPENAPI DOCUMENTATION
  // ==========================================================================
  describe("7. Swagger / OpenAPI Documentation", () => {
    it("should document Day 5 & Day 6 endpoints in openApiSpec", () => {
      const paths = openApiSpec.paths;
      expect(paths["/api/deals/manager-inspection"]).toBeDefined();
      expect(paths["/api/deals/pipeline-summary"]).toBeDefined();
      expect(paths["/api/deals/{id}/manager-summary"]).toBeDefined();
      expect(paths["/api/deals/nba-proposals/{id}/decision"]).toBeDefined();
      expect(paths["/api/deals/{id}/shared-owners"]).toBeDefined();
    });
  });
});
