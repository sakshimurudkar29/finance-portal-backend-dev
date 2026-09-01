import { preflightCustomerIdentity } from "../src/services/customerResolutionService";
import { CustomerCanonicalType, CustomerLifecycleState } from "../src/types/customer";

describe("Customer Identity Resolution Preflight", () => {
  const org1 = "org_preflight_alpha";
  const org2 = "org_preflight_beta";

  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      customer: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
    };
  });

  it("should return 'allow_create' when no matching candidate exists", async () => {
    mockDb.customer.findMany.mockResolvedValue([]);
    mockDb.customer.findFirst.mockResolvedValue(null);

    const result = await preflightCustomerIdentity(
      org1,
      {
        email: "brandnew@example.com",
        phone: "+15551112233",
        name: "New Corp",
      },
      mockDb as any
    );

    expect(result.action).toBe("allow_create");
    expect(result.matched).toBe(false);
    expect(result.candidateIds).toEqual([]);
    expect(result.candidates).toEqual([]);
    expect(result.isAmbiguous).toBe(false);
    expect(result.message).toContain("No conflicting identity detected");
  });

  it("should return 'link_existing' with high confidence for single exact match", async () => {
    const existing = {
      id: "cust_existing_1",
      organizationId: org1,
      name: "Existing Company",
      email: "existing@example.com",
      normalizedEmail: "existing@example.com",
      phone: "+15559998877",
      normalizedPhone: "+15559998877",
      canonicalType: CustomerCanonicalType.ORGANIZATION,
      lifecycleState: CustomerLifecycleState.ACTIVE,
      identityConfidence: 1.0,
      doNotContact: false,
      isMerged: false,
    };

    mockDb.customer.findMany.mockResolvedValue([existing]);

    const result = await preflightCustomerIdentity(
      org1,
      {
        email: "existing@example.com",
        phone: "+15559998877",
        name: "Existing Company Updated",
      },
      mockDb as any
    );

    expect(result.action).toBe("link_existing");
    expect(result.matched).toBe(true);
    expect(result.confidence).toBe(1.0);
    expect(result.candidateIds).toEqual(["cust_existing_1"]);
    expect(result.candidates[0].name).toBe("Existing Company");
    expect(result.recommendedCustomerId).toBe("cust_existing_1");
    expect(result.isAmbiguous).toBe(false);
  });

  it("should return 'merge_required' when signals match multiple distinct customer records in tenant", async () => {
    const cand1 = {
      id: "cust_alpha",
      organizationId: org1,
      name: "Alpha Corp",
      email: "alpha@corp.com",
      normalizedEmail: "alpha@corp.com",
      phone: "+15550001111",
      canonicalType: CustomerCanonicalType.ORGANIZATION,
      lifecycleState: CustomerLifecycleState.ACTIVE,
    };
    const cand2 = {
      id: "cust_beta",
      organizationId: org1,
      name: "Beta Corp",
      email: "beta@corp.com",
      normalizedEmail: "beta@corp.com",
      phone: "+15550002222",
      canonicalType: CustomerCanonicalType.ORGANIZATION,
      lifecycleState: CustomerLifecycleState.LEAD,
    };

    mockDb.customer.findMany.mockImplementation(async ({ where }: any) => {
      if (where.OR) {
        return [cand1, cand2];
      }
      if (where.id && where.id.in) {
        return [cand1, cand2];
      }
      return [];
    });

    const result = await preflightCustomerIdentity(
      org1,
      {
        email: "alpha@corp.com",
        phone: "+15550002222",
      },
      mockDb as any
    );

    expect(result.action).toBe("merge_required");
    expect(result.matched).toBe(false);
    expect(result.isAmbiguous).toBe(true);
    expect(result.candidateIds).toEqual(["cust_alpha", "cust_beta"]);
    expect(result.candidates).toHaveLength(2);
    expect(result.message).toContain("A merge or disambiguation is required");
  });

  it("should enforce tenant isolation in preflight", async () => {
    mockDb.customer.findMany.mockResolvedValue([]);
    mockDb.customer.findFirst.mockResolvedValue(null);

    const result = await preflightCustomerIdentity(
      org1,
      {
        email: "org2_user@domain.com",
      },
      mockDb as any
    );

    expect(result.action).toBe("allow_create");
    expect(mockDb.customer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: org1,
        }),
      })
    );
  });
});