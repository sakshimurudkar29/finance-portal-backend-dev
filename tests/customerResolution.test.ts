import { resolveCustomerIdentity } from "../src/services/customerResolutionService";
import { CustomerCanonicalType, CustomerLifecycleState } from "../src/types/customer";

describe("Customer Resolution Service", () => {
  const mockOrgId = "org_test_123";

  const customerA = {
    id: "cust_a",
    organizationId: mockOrgId,
    canonicalType: CustomerCanonicalType.INDIVIDUAL,
    name: "Alice Smith",
    email: "alice@example.com",
    normalizedEmail: "alice@example.com",
    phone: "+15551112222",
    normalizedPhone: "+15551112222",
    externalId: "ext_alice_001",
    externalSystem: "shopify",
    ownerId: null,
    lifecycleState: CustomerLifecycleState.ACTIVE,
    identityConfidence: 1.0,
    companyId: null,
    contactId: "contact_a",
    leadId: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    owner: null,
    company: null,
    contact: { id: "contact_a", name: "Alice Smith", email: "alice@example.com", phone: "+15551112222" },
    lead: null,
  };

  const customerB = {
    id: "cust_b",
    organizationId: mockOrgId,
    canonicalType: CustomerCanonicalType.ORGANIZATION,
    name: "Bob Jones",
    email: "bob@example.com",
    normalizedEmail: "bob@example.com",
    phone: "+15553334444",
    normalizedPhone: "+15553334444",
    externalId: "ext_bob_002",
    externalSystem: "stripe",
    ownerId: null,
    lifecycleState: CustomerLifecycleState.PROSPECT,
    identityConfidence: 1.0,
    companyId: "company_b",
    contactId: null,
    leadId: "lead_b",
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    owner: null,
    company: { id: "company_b", name: "Bob Corp", website: "https://bob.com" },
    contact: null,
    lead: { id: "lead_b", name: "Bob Jones", status: "QUALIFIED" },
  };

  it("should return exact match (confidence 1.0) for matching external ID and email", async () => {
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([customerA]),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {
        email: "ALICE@example.com",
        externalId: "ext_alice_001",
        externalSystem: "SHOPIFY",
      },
      mockPrisma
    );

    expect(result.matched).toBe(true);
    expect(result.customerId).toBe("cust_a");
    expect(result.identityConfidence).toBe(1.0);
    expect(result.matchReasons).toContain("EXTERNAL_ID_MATCH");
    expect(result.matchReasons).toContain("EMAIL_MATCH");
    expect(result.isAmbiguous).toBe(false);
  });

  it("should return high confidence (0.95) for normalized email match", async () => {
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([customerA]),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {
        email: "  Alice@Example.COM  ",
      },
      mockPrisma
    );

    expect(result.matched).toBe(true);
    expect(result.customerId).toBe("cust_a");
    expect(result.identityConfidence).toBe(0.95);
    expect(result.matchReasons).toContain("EMAIL_MATCH");
  });

  it("should return medium-high confidence (0.85) for normalized phone match", async () => {
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([customerA]),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {
        phone: "+1 (555) 111-2222",
      },
      mockPrisma
    );

    expect(result.matched).toBe(true);
    expect(result.customerId).toBe("cust_a");
    expect(result.identityConfidence).toBe(0.85);
    expect(result.matchReasons).toContain("PHONE_MATCH");
  });

  it("should return reference match confidence (0.75) for contactId, companyId, or leadId", async () => {
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([customerB]),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {
        companyId: "company_b",
      },
      mockPrisma
    );

    expect(result.matched).toBe(true);
    expect(result.customerId).toBe("cust_b");
    expect(result.identityConfidence).toBe(0.75);
    expect(result.matchReasons).toContain("COMPANY_REFERENCE_MATCH");
  });

  it("should detect ambiguity / conflict when signals match multiple distinct customers", async () => {
    // e.g. email matches Alice, but phone matches Bob
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([customerA, customerB]),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {
        email: "alice@example.com",
        phone: "+1 (555) 333-4444",
      },
      mockPrisma
    );

    expect(result.matched).toBe(false);
    expect(result.customerId).toBeNull();
    expect(result.isAmbiguous).toBe(true);
    expect(result.identityConfidence).toBe(0.0);
    expect(result.matchReasons).toContain("CONFLICTING_SIGNALS");
    expect(result.candidateCustomerIds).toEqual(["cust_a", "cust_b"]);
  });

  it("should return no match when candidate list and linked entities are empty", async () => {
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {
        email: "unknown@example.com",
      },
      mockPrisma
    );

    expect(result.matched).toBe(false);
    expect(result.customerId).toBeNull();
    expect(result.identityConfidence).toBe(0.0);
    expect(result.matchReasons).toContain("NO_MATCH_FOUND");
    expect(result.isAmbiguous).toBe(false);
  });

  it("should resolve customer via linked Contact/Lead when direct Customer email is not set", async () => {
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(customerA),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {
        email: "alice@example.com",
      },
      mockPrisma
    );

    expect(result.matched).toBe(true);
    expect(result.customerId).toBe("cust_a");
    expect(result.identityConfidence).toBe(0.85);
    expect(result.matchReasons).toContain("LINKED_ENTITY_MATCH");
  });

  it("should return early when no signals are provided", async () => {
    const mockPrisma: any = {
      customer: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
    };

    const result = await resolveCustomerIdentity(
      mockOrgId,
      {},
      mockPrisma
    );

    expect(result.matched).toBe(false);
    expect(result.matchReasons).toContain("NO_IDENTIFIER_SIGNALS_PROVIDED");
    expect(mockPrisma.customer.findMany).not.toHaveBeenCalled();
  });
});
