import { prisma } from "../../src/lib/prisma";
import { CrmRiskRuleEngineService } from "../../src/services/sales/crmRiskRuleEngine.service";
import { CrmUpdateProposalService } from "../../src/services/sales/crmUpdateProposal.service";

jest.mock("../../src/lib/prisma", () => {
  return {
    prisma: {
      $transaction: jest.fn(async (cb) => {
        return await cb(prisma);
      }),
      crmUpdateProposal: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      crmApprovalRule: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        upsert: jest.fn(),
      },
      customer: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      deal: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      contact: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      lead: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      company: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      auditLog: {
        create: jest.fn(),
      },
    },
  };
});

describe("BE-1 Sales Execution: CRM Update Proposals & Risk Rule Engine", () => {
  const orgA = "org_enterprise_alpha";
  const orgB = "org_enterprise_beta";
  const privilegedUser = { id: "usr_admin_01", role: "ADMIN", organizationId: orgA };
  const standardUser = { id: "usr_rep_01", role: "SALES_REP", organizationId: orgA };

  let inMemoryProposals: any[] = [];
  let inMemoryRules: any[] = [];
  let inMemoryCustomers: any[] = [];
  let inMemoryDeals: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    inMemoryProposals = [];
    inMemoryRules = [];

    inMemoryCustomers = [
      {
        id: "cust_acme_01",
        organizationId: orgA,
        name: "Acme Corp",
        website: "https://acme.com",
        lifecycleState: "ACTIVE",
        mrr: 10000,
      },
    ];

    inMemoryDeals = [
      {
        id: "deal_pipeline_01",
        organizationId: orgA,
        name: "Acme Global Expansion",
        stage: "PROPOSAL",
        amount: 120000,
      },
    ];

    // Wire up mock implementations
    (prisma.crmApprovalRule.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryRules.find((r) => {
          if (r.organizationId !== where.organizationId) return false;
          if (where.isActive !== undefined && r.isActive !== where.isActive) return false;
          return true;
        }) || null
      );
    });

    (prisma.crmApprovalRule.upsert as jest.Mock).mockImplementation(async ({ create, update, where }) => {
      const idx = inMemoryRules.findIndex(
        (r) =>
          r.organizationId === where.organizationId_targetEntityType_fieldName.organizationId &&
          r.targetEntityType === where.organizationId_targetEntityType_fieldName.targetEntityType &&
          r.fieldName === where.organizationId_targetEntityType_fieldName.fieldName
      );
      if (idx >= 0) {
        inMemoryRules[idx] = { ...inMemoryRules[idx], ...update };
        return inMemoryRules[idx];
      }
      const rule = { id: `rule_${Date.now()}`, ...create };
      inMemoryRules.push(rule);
      return rule;
    });

    (prisma.crmUpdateProposal.create as jest.Mock).mockImplementation(async ({ data }) => {
      const p = { id: `prop_${Date.now()}_${Math.random()}`, createdAt: new Date(), ...data };
      inMemoryProposals.push(p);
      return p;
    });

    (prisma.crmUpdateProposal.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryProposals.find((p) => {
          if (where.id && p.id !== where.id) return false;
          if (where.organizationId && p.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    (prisma.crmUpdateProposal.update as jest.Mock).mockImplementation(async ({ where, data }) => {
      const p = inMemoryProposals.find((x) => x.id === where.id);
      if (!p) throw new Error("Not found");
      Object.assign(p, data);
      return p;
    });

    (prisma.crmUpdateProposal.findMany as jest.Mock).mockImplementation(async ({ where }) => {
      return inMemoryProposals.filter((p) => {
        if (where.organizationId && p.organizationId !== where.organizationId) return false;
        if (where.status && p.status !== where.status) return false;
        if (where.riskLevel && p.riskLevel !== where.riskLevel) return false;
        return true;
      });
    });

    (prisma.crmUpdateProposal.count as jest.Mock).mockImplementation(async () => inMemoryProposals.length);

    (prisma.customer.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryCustomers.find((c) => {
          if (where.id && c.id !== where.id) return false;
          if (where.organizationId && c.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    (prisma.customer.update as jest.Mock).mockImplementation(async ({ where, data }) => {
      const c = inMemoryCustomers.find((x) => x.id === where.id);
      if (!c) throw new Error("Customer not found");
      Object.assign(c, data);
      return c;
    });

    (prisma.deal.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryDeals.find((d) => {
          if (where.id && d.id !== where.id) return false;
          if (where.organizationId && d.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    (prisma.deal.update as jest.Mock).mockImplementation(async ({ where, data }) => {
      const d = inMemoryDeals.find((x) => x.id === where.id);
      if (!d) throw new Error("Deal not found");
      Object.assign(d, data);
      return d;
    });
  });

  describe("Risk Evaluation Engine (CrmRiskRuleEngineService)", () => {
    it("evaluates financial field changes as HIGH risk requiring approval", async () => {
      const evalResult = await CrmRiskRuleEngineService.evaluateRisk(
        orgA,
        "DEAL",
        "amount",
        150000,
        120000,
        0.98
      );

      expect(evalResult.riskLevel).toBe("HIGH");
      expect(evalResult.riskCategory).toBe("FINANCIAL");
      expect(evalResult.approvalRequirement).toBe("REQUIRES_APPROVAL");
      expect(evalResult.requiresHumanVerification).toBe(true);
    });

    it("evaluates destructive stage transition (LOST/CHURNED) as HIGH risk", async () => {
      const evalResult = await CrmRiskRuleEngineService.evaluateRisk(
        orgA,
        "DEAL",
        "stage",
        "CLOSED_LOST",
        "PROPOSAL",
        0.95
      );

      expect(evalResult.riskLevel).toBe("HIGH");
      expect(evalResult.riskCategory).toBe("STAGE_CHANGE");
      expect(evalResult.isDestructive).toBe(true);
      expect(evalResult.approvalRequirement).toBe("REQUIRES_APPROVAL");
    });

    it("auto-applies non-destructive metadata updates when confidence meets threshold (>= 0.90)", async () => {
      const evalResult = await CrmRiskRuleEngineService.evaluateRisk(
        orgA,
        "CUSTOMER",
        "website",
        "https://acmeglobal.com",
        "https://acme.com",
        0.95
      );

      expect(evalResult.riskLevel).toBe("LOW");
      expect(evalResult.riskCategory).toBe("METADATA");
      expect(evalResult.approvalRequirement).toBe("AUTO_APPLY");
      expect(evalResult.requiresHumanVerification).toBe(false);
    });

    it("respects custom tenant approval rule overrides", async () => {
      inMemoryRules.push({
        id: "rule_override_01",
        organizationId: orgA,
        targetEntityType: "CUSTOMER",
        fieldName: "website",
        riskLevel: "HIGH",
        approvalRequirement: "REQUIRES_APPROVAL",
        isActive: true,
      });

      const evalResult = await CrmRiskRuleEngineService.evaluateRisk(
        orgA,
        "CUSTOMER",
        "website",
        "https://acmenew.com",
        "https://acme.com",
        0.99
      );

      expect(evalResult.riskLevel).toBe("HIGH");
      expect(evalResult.approvalRequirement).toBe("REQUIRES_APPROVAL");
    });
  });

  describe("Proposal Creation & Auto-Apply Lifecycle", () => {
    it("auto-applies low-risk high-confidence metadata update directly to CRM entity", async () => {
      const proposal = await CrmUpdateProposalService.createProposal(
        orgA,
        {
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_acme_01",
          field: "website",
          proposedValue: "https://acme-upgraded.com",
          confidence: 0.96,
          rationale: "Website updated based on verified company domain redirect",
        },
        "system"
      );

      expect(proposal.status).toBe("APPLIED");
      expect(proposal.appliedById).toBe("system");
      expect(proposal.appliedAt).toBeDefined();

      // Check entity mutation occurred
      const cust = inMemoryCustomers.find((c) => c.id === "cust_acme_01");
      expect(cust.website).toBe("https://acme-upgraded.com");

      // Check audit log
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "CRM_PROPOSAL_AUTO_APPLIED",
          }),
        })
      );
    });

    it("persists high-risk financial update in PENDING status without applying mutation", async () => {
      const proposal = await CrmUpdateProposalService.createProposal(
        orgA,
        {
          targetEntityType: "DEAL",
          targetEntityId: "deal_pipeline_01",
          field: "amount",
          proposedValue: 200000,
          confidence: 0.88,
          rationale: "Client verbally agreed to expand contract value",
        },
        standardUser.id
      );

      expect(proposal.status).toBe("PENDING");
      expect(proposal.riskLevel).toBe("HIGH");
      expect(proposal.appliedAt).toBeUndefined();

      // Ensure entity was NOT mutated yet
      const deal = inMemoryDeals.find((d) => d.id === "deal_pipeline_01");
      expect(deal.amount).toBe(120000);
    });

    it("fails with error if target entity does not exist in tenant", async () => {
      await expect(
        CrmUpdateProposalService.createProposal(orgA, {
          targetEntityType: "CUSTOMER",
          targetEntityId: "non_existent_id",
          field: "name",
          proposedValue: "Ghost Corp",
          rationale: "Invalid proposal",
        })
      ).rejects.toThrow("not found in this organization");
    });
  });

  describe("Proposal Approval, Rejection, and Application", () => {
    let pendingProposal: any;

    beforeEach(async () => {
      pendingProposal = await CrmUpdateProposalService.createProposal(
        orgA,
        {
          targetEntityType: "DEAL",
          targetEntityId: "deal_pipeline_01",
          field: "amount",
          proposedValue: 250000,
          confidence: 0.9,
          rationale: "Contract expansion",
        },
        standardUser.id
      );
    });

    it("allows privileged user to approve proposal", async () => {
      const approved = await CrmUpdateProposalService.approveProposal(
        pendingProposal.id,
        orgA,
        privilegedUser,
        "Verified against revised SOW document"
      );

      expect(approved.status).toBe("APPROVED");
      expect(approved.reviewedById).toBe(privilegedUser.id);
      expect(approved.reviewedAt).toBeDefined();
    });

    it("blocks unprivileged user from approving proposal", async () => {
      await expect(
        CrmUpdateProposalService.approveProposal(
          pendingProposal.id,
          orgA,
          standardUser,
          "Attempted self-approval"
        )
      ).rejects.toThrow("does not have permission");
    });

    it("allows rejection of proposal with mandatory reason", async () => {
      const rejected = await CrmUpdateProposalService.rejectProposal(
        pendingProposal.id,
        orgA,
        privilegedUser,
        "Customer has not signed financial addendum"
      );

      expect(rejected.status).toBe("REJECTED");
      expect(rejected.rejectionReason).toBe("Customer has not signed financial addendum");
      expect(rejected.reviewedById).toBe(privilegedUser.id);
    });

    it("applies approved proposal to CRM entity and writes audit log", async () => {
      // 1. Approve
      await CrmUpdateProposalService.approveProposal(pendingProposal.id, orgA, privilegedUser);

      // 2. Apply
      const applied = await CrmUpdateProposalService.applyProposal(
        pendingProposal.id,
        orgA,
        privilegedUser
      );

      expect(applied.status).toBe("APPLIED");
      expect(applied.appliedById).toBe(privilegedUser.id);

      // Verify entity was updated
      const deal = inMemoryDeals.find((d) => d.id === "deal_pipeline_01");
      expect(deal.amount).toBe(250000);

      // Verify audit log
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "CRM_PROPOSAL_APPLIED",
          }),
        })
      );
    });

    it("prevents applying proposal that has already been applied", async () => {
      await CrmUpdateProposalService.approveProposal(pendingProposal.id, orgA, privilegedUser);
      await CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser);

      await expect(
        CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser)
      ).rejects.toThrow("already been applied");
    });

    it("Regression 1: force=true + approval-required proposal MUST fail", async () => {
      expect(pendingProposal.approvalRequirement).toBe("REQUIRES_APPROVAL");
      await expect(
        CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser, true)
      ).rejects.toThrow("Cannot apply proposal requiring mandatory approval");
    });

    it("Regression 2: force=true + high-risk proposal MUST fail", async () => {
      expect(pendingProposal.riskLevel).toBe("HIGH");
      await expect(
        CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser, true)
      ).rejects.toThrow("Cannot apply proposal requiring mandatory approval");
    });

    it("Regression 3: approved proposal -> apply succeeds", async () => {
      await CrmUpdateProposalService.approveProposal(pendingProposal.id, orgA, privilegedUser);
      const applied = await CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser);
      expect(applied.status).toBe("APPLIED");
    });

    it("Regression 4: rejected proposal -> apply fails even if force=true is passed", async () => {
      await CrmUpdateProposalService.rejectProposal(
        pendingProposal.id,
        orgA,
        privilegedUser,
        "Proposal rejected due to budget dispute"
      );

      await expect(
        CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser, true)
      ).rejects.toThrow("Cannot apply a rejected proposal");
    });

    it("Regression 5: duplicate apply -> safely rejected and idempotent", async () => {
      await CrmUpdateProposalService.approveProposal(pendingProposal.id, orgA, privilegedUser);
      await CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser);

      await expect(
        CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, privilegedUser)
      ).rejects.toThrow("already been applied");
    });

    it("blocks unprivileged user from applying proposal", async () => {
      await CrmUpdateProposalService.approveProposal(pendingProposal.id, orgA, privilegedUser);
      await expect(
        CrmUpdateProposalService.applyProposal(pendingProposal.id, orgA, standardUser)
      ).rejects.toThrow("User does not have permission to apply CRM proposals");
    });
  });

  describe("Tenant Isolation Enforcement", () => {
    it("prevents User from Org B from viewing or approving Org A proposals", async () => {
      const propA = await CrmUpdateProposalService.createProposal(
        orgA,
        {
          targetEntityType: "DEAL",
          targetEntityId: "deal_pipeline_01",
          field: "amount",
          proposedValue: 300000,
          rationale: "Org A proposal",
        },
        privilegedUser.id
      );

      const userOrgB = { id: "usr_attacker", role: "ADMIN", organizationId: orgB };

      // Org B queries Org A proposal
      const fetched = await CrmUpdateProposalService.getProposalById(propA.id, orgB);
      expect(fetched).toBeNull();

      // Org B attempts to approve Org A proposal
      await expect(
        CrmUpdateProposalService.approveProposal(propA.id, orgB, userOrgB)
      ).rejects.toThrow("Proposal not found");
    });
  });
});
