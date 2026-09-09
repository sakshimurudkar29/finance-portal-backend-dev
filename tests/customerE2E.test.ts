import { CustomerService } from "../src/services/customerService";
import { resolveCustomerIdentity, preflightCustomerIdentity } from "../src/services/customerResolutionService";
import { CustomerCanonicalType, CustomerLifecycleState } from "../src/types/customer";

describe("Customer Core End-to-End Workflow Verification", () => {
  const tenantOrg = "org_e2e_enterprise";
  const userAdmin = "user_admin_e2e";

  let service: CustomerService;
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      $transaction: jest.fn(async (cb: any) => cb(mockDb)),
      customer: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      user: {
        findFirst: jest.fn(),
      },
      deal: {
        create: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      contact: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      lead: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      customerTimelineEvent: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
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

  it("should complete full E2E lifecycle: Create -> Resolve -> Preflight -> Merge -> Preferences -> Ownership", async () => {
    // Step 1: Create Primary Customer
    const createdPrimary = {
      id: "cust_primary_100",
      organizationId: tenantOrg,
      canonicalType: CustomerCanonicalType.ORGANIZATION,
      name: "Global Tech Inc",
      email: "contact@globaltech.com",
      normalizedEmail: "contact@globaltech.com",
      phone: "+15550009999",
      normalizedPhone: "+15550009999",
      lifecycleState: CustomerLifecycleState.PROSPECT,
      identityConfidence: 1.0,
      doNotContact: false,
      isMerged: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    mockDb.customer.create.mockResolvedValue(createdPrimary);
    const customer = await service.createCustomer(tenantOrg, {
      name: "Global Tech Inc",
      email: "contact@globaltech.com",
      phone: "+15550009999",
      canonicalType: CustomerCanonicalType.ORGANIZATION,
    });
    expect(customer.id).toBe("cust_primary_100");

    // Step 2: Resolve Identity against existing primary
    mockDb.customer.findMany.mockResolvedValue([createdPrimary]);
    const resolution = await resolveCustomerIdentity(tenantOrg, {
      email: "contact@globaltech.com",
    }, mockDb as any);
    expect(resolution.matched).toBe(true);
    expect(resolution.customerId).toBe("cust_primary_100");
    expect(resolution.identityConfidence).toBe(0.95);

    // Step 3: Preflight check before secondary form submission
    const preflight = await preflightCustomerIdentity(tenantOrg, {
      email: "contact@globaltech.com",
    }, mockDb as any);
    expect(preflight.action).toBe("link_existing");
    expect(preflight.recommendedCustomerId).toBe("cust_primary_100");

    // Step 4: Merge secondary customer into primary
    const secondaryCustomer = {
      id: "cust_secondary_200",
      organizationId: tenantOrg,
      canonicalType: CustomerCanonicalType.ORGANIZATION,
      name: "Global Tech Subsidiary",
      email: "billing@globaltech.com",
      phone: "+15550008888",
      normalizedPhone: "+15550008888",
      lifecycleState: CustomerLifecycleState.ACTIVE,
      doNotContact: false,
      isMerged: false,
    };

    mockDb.customer.findFirst.mockResolvedValue(createdPrimary);
    mockDb.customer.findMany.mockResolvedValue([secondaryCustomer]);
    mockDb.customer.update.mockResolvedValue({
      ...createdPrimary,
      lifecycleState: CustomerLifecycleState.ACTIVE,
      updatedAt: new Date(),
    });
    mockDb.customerMergeAudit.create.mockResolvedValue({
      id: "audit_e2e_1",
      organizationId: tenantOrg,
      survivorId: "cust_primary_100",
      loserIds: ["cust_secondary_200"],
      changes: [],
      createdAt: new Date(),
    });

    const mergeResult = await service.mergeCustomers(tenantOrg, userAdmin, {
      survivorId: "cust_primary_100",
      loserIds: ["cust_secondary_200"],
    });
    expect(mergeResult.customer.id).toBe("cust_primary_100");
    expect(mockDb.deal.updateMany).toHaveBeenCalledWith({
      where: { customerId: { in: ["cust_secondary_200"] }, organizationId: tenantOrg },
      data: { customerId: "cust_primary_100" },
    });

    // Step 5: Update Customer Preferences & Consent
    mockDb.customer.findFirst.mockResolvedValue(createdPrimary);
    mockDb.customer.update.mockResolvedValue({
      ...createdPrimary,
      language: "en",
      timezone: "America/Chicago",
      preferredChannel: "EMAIL",
      consentStatus: "OPTED_IN",
      doNotContact: false,
      updatedAt: new Date(),
    });

    const prefs = await service.updateCustomerPreferences(tenantOrg, "cust_primary_100", {
      language: "en",
      timezone: "America/Chicago",
      preferredChannel: "EMAIL",
      consentStatus: "OPTED_IN",
    });
    expect(prefs.language).toBe("en");
    expect(prefs.timezone).toBe("America/Chicago");
    expect(prefs.preferredChannel).toBe("EMAIL");

    // Step 6: Update Customer Ownership
    mockDb.user.findFirst.mockResolvedValue({ id: "user_senior_ae", organizationId: tenantOrg });
    mockDb.customer.update.mockResolvedValue({
      ...createdPrimary,
      ownerId: "user_senior_ae",
      team: "Enterprise Mid-West",
      accountPlan: "TIER_1_ENTERPRISE",
      owner: { id: "user_senior_ae", name: "Senior AE", email: "ae@zyoris.com" },
      updatedAt: new Date(),
    });

    const ownership = await service.updateCustomerOwnership(tenantOrg, "cust_primary_100", {
      ownerId: "user_senior_ae",
      team: "Enterprise Mid-West",
      accountPlan: "TIER_1_ENTERPRISE",
    });
    expect(ownership.ownerId).toBe("user_senior_ae");
    expect(ownership.team).toBe("Enterprise Mid-West");
    expect(ownership.accountPlan).toBe("TIER_1_ENTERPRISE");
  });
});