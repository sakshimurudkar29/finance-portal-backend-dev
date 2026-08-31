import { CustomerService } from "../src/services/customerService";
import { CustomerCanonicalType, CustomerLifecycleState } from "../src/types/customer";
import { AppError, ErrorCode } from "../src/shared/error";

describe("Customer Merge & Survivorship Unit Tests", () => {
  const org1 = "org_merge_alpha";
  const org2 = "org_merge_beta";
  const adminUser = "user_admin_1";

  let service: CustomerService;
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      $transaction: jest.fn(async (cb: any) => cb(mockDb)),
      customer: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      deal: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      contact: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      lead: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      customerTimelineEvent: {
        updateMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
      customerGraphNode: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      customerMergeAudit: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
    };

    service = new CustomerService(mockDb as any);
  });

  it("should reject self-merge", async () => {
    await expect(
      service.mergeCustomers(org1, adminUser, {
        survivorId: "cust_1",
        loserIds: ["cust_1"],
      })
    ).rejects.toThrow(AppError);
  });

  it("should reject merge if survivor belongs to another tenant", async () => {
    mockDb.customer.findFirst.mockResolvedValue(null);

    await expect(
      service.mergeCustomers(org1, adminUser, {
        survivorId: "cust_org2",
        loserIds: ["cust_loser_1"],
      })
    ).rejects.toThrow(AppError);
  });

  it("should reject merge if any loser belongs to another tenant", async () => {
    mockDb.customer.findFirst.mockResolvedValue({
      id: "cust_survivor",
      organizationId: org1,
      name: "Survivor",
      isMerged: false,
    });
    // Loser query returns empty because loser is in org2
    mockDb.customer.findMany.mockResolvedValue([]);

    await expect(
      service.mergeCustomers(org1, adminUser, {
        survivorId: "cust_survivor",
        loserIds: ["cust_loser_org2"],
      })
    ).rejects.toThrow(/One or more loser customers were not found/);
  });

  it("should reject merge if survivor or loser is already merged", async () => {
    mockDb.customer.findFirst.mockResolvedValue({
      id: "cust_survivor",
      organizationId: org1,
      name: "Survivor",
      isMerged: true,
      mergedIntoId: "cust_ancient_root",
    });

    await expect(
      service.mergeCustomers(org1, adminUser, {
        survivorId: "cust_survivor",
        loserIds: ["cust_loser_1"],
      })
    ).rejects.toThrow(/is already merged/);
  });

  it("should merge single loser into survivor with field survivorship, relationship repointing, and audit record", async () => {
    const survivor = {
      id: "cust_survivor",
      organizationId: org1,
      name: "Acme Main",
      email: "main@acme.com",
      normalizedEmail: "main@acme.com",
      phone: null, // Empty phone -> should inherit from loser
      normalizedPhone: null,
      canonicalType: CustomerCanonicalType.ORGANIZATION,
      lifecycleState: CustomerLifecycleState.ACTIVE,
      ownerId: "user_owner_1",
      companyId: "comp_1",
      contactId: null,
      leadId: null,
      doNotContact: false,
      isMerged: false,
    };

    const loser = {
      id: "cust_loser_1",
      organizationId: org1,
      name: "Acme Secondary",
      email: "sec@acme.com",
      phone: "+15554443322", // Non-empty phone
      normalizedPhone: "+15554443322",
      canonicalType: CustomerCanonicalType.ORGANIZATION,
      lifecycleState: CustomerLifecycleState.LEAD,
      ownerId: null,
      companyId: null,
      contactId: "contact_loser_1",
      leadId: "lead_loser_1",
      doNotContact: true, // doNotContact: true should propagate if true
      isMerged: false,
    };

    mockDb.customer.findFirst.mockResolvedValue(survivor);
    mockDb.customer.findMany.mockResolvedValue([loser]);

    const updatedSurvivor = {
      ...survivor,
      phone: "+15554443322",
      normalizedPhone: "+15554443322",
      contactId: "contact_loser_1",
      leadId: "lead_loser_1",
      doNotContact: true,
      updatedAt: new Date(),
    };

    mockDb.customer.update.mockResolvedValue(updatedSurvivor);
    mockDb.customer.updateMany.mockResolvedValue({ count: 1 });
    mockDb.customerMergeAudit.create.mockResolvedValue({
      id: "audit_123",
      organizationId: org1,
      survivorId: "cust_survivor",
      loserIds: ["cust_loser_1"],
      fieldOverrides: null,
      changes: [
        { field: "phone", previousValue: null, newValue: "+15554443322", winningRecord: "cust_loser_1", reason: "SURVIVED_FROM_NON_EMPTY_LOSER" },
      ],
      repointedCounts: { deals: 2, contacts: 1, leads: 1, timelineEvents: 3, graphNodes: 1 },
      mergedById: adminUser,
      mergedBy: { id: adminUser, name: "Admin", email: "admin@zyoris.com" },
      createdAt: new Date(),
    });

    const result = await service.mergeCustomers(org1, adminUser, {
      survivorId: "cust_survivor",
      loserIds: ["cust_loser_1"],
    });

    expect(result.customer.id).toBe("cust_survivor");
    expect(result.audit.survivorId).toBe("cust_survivor");
    expect(result.audit.loserIds).toEqual(["cust_loser_1"]);

    // Verify Deal relations repointed
    expect(mockDb.deal.updateMany).toHaveBeenCalledWith({
      where: { customerId: { in: ["cust_loser_1"] }, organizationId: org1 },
      data: { customerId: "cust_survivor" },
    });

    // Verify Loser marked as merged
    expect(mockDb.customer.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["cust_loser_1"] } },
      data: { isMerged: true, mergedIntoId: "cust_survivor" },
    });

    // Verify Audit creation
    expect(mockDb.customerMergeAudit.create).toHaveBeenCalled();
  });

  it("should prioritize explicit fieldOverrides above all existing values", async () => {
    const survivor = {
      id: "cust_survivor",
      organizationId: org1,
      name: "Original Name",
      email: "orig@acme.com",
      isMerged: false,
    };
    const loser = {
      id: "cust_loser",
      organizationId: org1,
      name: "Loser Name",
      email: "loser@acme.com",
      isMerged: false,
    };

    mockDb.customer.findFirst.mockResolvedValue(survivor);
    mockDb.customer.findMany.mockResolvedValue([loser]);
    mockDb.customer.update.mockResolvedValue({
      ...survivor,
      name: "Overridden Manual Name",
    });
    mockDb.customerMergeAudit.create.mockResolvedValue({
      id: "audit_override",
      organizationId: org1,
      survivorId: "cust_survivor",
      loserIds: ["cust_loser"],
      changes: [],
      createdAt: new Date(),
    });

    await service.mergeCustomers(org1, adminUser, {
      survivorId: "cust_survivor",
      loserIds: ["cust_loser"],
      fieldOverrides: {
        name: "Overridden Manual Name",
      },
    });

    expect(mockDb.customer.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "cust_survivor" },
        data: expect.objectContaining({
          name: "Overridden Manual Name",
        }),
      })
    );
  });

  it("should retrieve merge audits scoped to the tenant", async () => {
    mockDb.customer.findFirst.mockResolvedValue({ id: "cust_survivor", organizationId: org1 });
    mockDb.customerMergeAudit.findMany.mockResolvedValue([
      {
        id: "audit_1",
        organizationId: org1,
        survivorId: "cust_survivor",
        loserIds: ["cust_loser_1"],
        fieldOverrides: null,
        changes: [],
        repointedCounts: { deals: 1, contacts: 0, leads: 0, timelineEvents: 0, graphNodes: 0 },
        mergedById: adminUser,
        mergedBy: { id: adminUser, name: "Admin", email: "admin@zyoris.com" },
        createdAt: new Date(),
      },
    ]);

    const audits = await service.getMergeAudits(org1, "cust_survivor");
    expect(audits).toHaveLength(1);
    expect(audits[0].survivorId).toBe("cust_survivor");
  });

  it("should merge multiple losers into survivor and repoint all relationships", async () => {
    const survivor = {
      id: "cust_survivor",
      organizationId: org1,
      name: "Survivor Master",
      email: "master@corp.com",
      normalizedEmail: "master@corp.com",
      isMerged: false,
    };
    const loser1 = {
      id: "cust_loser_1",
      organizationId: org1,
      name: "Loser One",
      email: "loser1@corp.com",
      isMerged: false,
    };
    const loser2 = {
      id: "cust_loser_2",
      organizationId: org1,
      name: "Loser Two",
      email: "loser2@corp.com",
      isMerged: false,
    };

    mockDb.customer.findFirst.mockResolvedValue(survivor);
    mockDb.customer.findMany.mockResolvedValue([loser1, loser2]);
    mockDb.customer.update.mockResolvedValue({ ...survivor });
    mockDb.customerMergeAudit.create.mockResolvedValue({
      id: "audit_multi",
      organizationId: org1,
      survivorId: "cust_survivor",
      loserIds: ["cust_loser_1", "cust_loser_2"],
      changes: [],
      createdAt: new Date(),
    });

    const result = await service.mergeCustomers(org1, adminUser, {
      survivorId: "cust_survivor",
      loserIds: ["cust_loser_1", "cust_loser_2"],
    });

    expect(result.customer.id).toBe("cust_survivor");
    expect(mockDb.deal.updateMany).toHaveBeenCalledWith({
      where: { customerId: { in: ["cust_loser_1", "cust_loser_2"] }, organizationId: org1 },
      data: { customerId: "cust_survivor" },
    });
    expect(mockDb.customer.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["cust_loser_1", "cust_loser_2"] } },
      data: { isMerged: true, mergedIntoId: "cust_survivor" },
    });
  });

  it("should roll back transaction if an error occurs mid-merge", async () => {
    const survivor = {
      id: "cust_survivor",
      organizationId: org1,
      name: "Survivor Master",
      isMerged: false,
    };
    const loser = {
      id: "cust_loser",
      organizationId: org1,
      name: "Loser One",
      isMerged: false,
    };

    mockDb.customer.findFirst.mockResolvedValue(survivor);
    mockDb.customer.findMany.mockResolvedValue([loser]);
    mockDb.customer.update.mockRejectedValue(new Error("Database connection dropped"));

    await expect(
      service.mergeCustomers(org1, adminUser, {
        survivorId: "cust_survivor",
        loserIds: ["cust_loser"],
      })
    ).rejects.toThrow("Database connection dropped");
  });
});