import { Prisma } from "@prisma/client";
import { CustomerService } from "../src/services/customerService";
import { CustomerCanonicalType, CustomerLifecycleState } from "../src/types/customer";
import { AppError, ErrorCode } from "../src/shared/error";

describe("CustomerService Unit & Domain Logic Tests", () => {
  const org1 = "org_alpha";
  const org2 = "org_beta";

  let mockDb: any;
  let service: CustomerService;

  beforeEach(() => {
    mockDb = {
      customer: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      user: {
        findFirst: jest.fn(),
      },
      company: {
        findFirst: jest.fn(),
      },
      contact: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      lead: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      leadStatusHistory: {
        create: jest.fn(),
      },
      leadActivity: {
        create: jest.fn(),
      },
      deal: {
        create: jest.fn(),
      },
      $transaction: jest.fn((callback) => callback(mockDb)),
    };
    service = new CustomerService(mockDb);
  });

  describe("createCustomer", () => {
    it("should create customer with normalized email, phone, and external identifiers", async () => {
      mockDb.customer.findFirst.mockResolvedValue(null);
      mockDb.customer.create.mockImplementation(({ data }: any) => ({
        id: "cust_101",
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await service.createCustomer(org1, {
        name: "  Sarah Connor  ",
        email: "  Sarah.Connor@Resistance.ORG ",
        phone: "+1 (555) 432-1098",
        externalId: "  usr_9988  ",
        externalSystem: "  Shopify  ",
        canonicalType: CustomerCanonicalType.INDIVIDUAL,
      });

      expect(result.id).toBe("cust_101");
      expect(result.name).toBe("Sarah Connor");
      expect(result.normalizedEmail).toBe("sarah.connor@resistance.org");
      expect(result.normalizedPhone).toBe("+15554321098");
      expect(result.externalSystem).toBe("shopify");
      expect(result.externalId).toBe("usr_9988");
      expect(result.organizationId).toBe(org1);
    });

    it("should allow multiple customers with null email/phone in same tenant", async () => {
      mockDb.customer.create.mockImplementation(({ data }: any) => ({
        id: "cust_anonymous",
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result1 = await service.createCustomer(org1, { name: "Walk-in 1" });
      const result2 = await service.createCustomer(org1, { name: "Walk-in 2" });

      expect(result1.id).toBe("cust_anonymous");
      expect(result2.id).toBe("cust_anonymous");
    });

    it("should reject customer creation with duplicate normalized email in same tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValueOnce({
        id: "cust_existing",
        normalizedEmail: "duplicate@example.com",
        organizationId: org1,
      });

      await expect(
        service.createCustomer(org1, {
          name: "Duplicate User",
          email: "DUPLICATE@example.com",
        })
      ).rejects.toThrow(AppError);
    });

    it("should reject customer creation with duplicate normalized phone in same tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValueOnce({
        id: "cust_phone_dup",
        normalizedPhone: "+15554321098",
        organizationId: org1,
      });

      await expect(
        service.createCustomer(org1, {
          name: "Phone Dup",
          phone: "+1 555-432-1098",
        })
      ).rejects.toThrow(AppError);
    });

    it("should catch Prisma P2002 unique constraint race condition and return 409 conflict", async () => {
      mockDb.customer.findFirst.mockResolvedValue(null);
      const p2002Err = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "5.22.0",
      });
      mockDb.customer.create.mockRejectedValueOnce(p2002Err);

      await expect(
        service.createCustomer(org1, {
          name: "Race Condition Test",
          email: "race@example.com",
        })
      ).rejects.toThrow(AppError);
    });

    it("should validate that foreign key references belong to the same organization", async () => {
      mockDb.user.findFirst.mockResolvedValue(null); // not found in org1
      await expect(
        service.createCustomer(org1, {
          name: "Invalid Owner Test",
          ownerId: "user_from_different_org",
        })
      ).rejects.toThrow(/Specified owner does not belong to this organization/);

      mockDb.user.findFirst.mockResolvedValue({ id: "valid_owner" });
      mockDb.company.findFirst.mockResolvedValue(null); // company not found
      await expect(
        service.createCustomer(org1, {
          name: "Invalid Company Test",
          companyId: "company_from_other_org",
        })
      ).rejects.toThrow(/Specified company does not belong to this organization/);

      mockDb.company.findFirst.mockResolvedValue({ id: "valid_comp" });
      mockDb.contact.findFirst.mockResolvedValue(null); // contact not found
      await expect(
        service.createCustomer(org1, {
          name: "Invalid Contact Test",
          contactId: "contact_from_other_org",
        })
      ).rejects.toThrow(/Specified contact does not belong to this organization/);

      mockDb.contact.findFirst.mockResolvedValue({ id: "valid_contact" });
      mockDb.lead.findFirst.mockResolvedValue(null); // lead not found
      await expect(
        service.createCustomer(org1, {
          name: "Invalid Lead Test",
          leadId: "lead_from_other_org",
        })
      ).rejects.toThrow(/Specified lead does not belong to this organization/);
    });
  });

  describe("getCustomerById - Tenant Isolation", () => {
    it("should return customer if found within the tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_101",
        organizationId: org1,
        name: "Alice",
        email: "alice@example.com",
        normalizedEmail: "alice@example.com",
        phone: null,
        normalizedPhone: null,
        externalId: null,
        externalSystem: null,
        ownerId: null,
        lifecycleState: CustomerLifecycleState.ACTIVE,
        identityConfidence: 1.0,
        companyId: null,
        contactId: null,
        leadId: null,
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const customer = await service.getCustomerById(org1, "cust_101");
      expect(customer.id).toBe("cust_101");
      expect(mockDb.customer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "cust_101", organizationId: org1 },
        })
      );
    });

    it("should reject cross-tenant retrieval with 404", async () => {
      mockDb.customer.findFirst.mockResolvedValue(null); // Not found in org2

      await expect(service.getCustomerById(org2, "cust_101")).rejects.toThrow(
        AppError
      );
    });
  });

  describe("updateCustomer", () => {
    it("should reject update when leadId belongs to another tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_101",
        organizationId: org1,
        name: "Alice",
      });
      mockDb.lead.findFirst.mockResolvedValue(null); // Lead not found in org1

      await expect(
        service.updateCustomer(org1, "cust_101", {
          leadId: "lead_from_other_org",
        })
      ).rejects.toThrow(/Specified lead does not belong to this organization/);
    });

    it("should catch Prisma P2002 error in update and throw CUSTOMER_DUPLICATE", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_101",
        organizationId: org1,
        name: "Alice",
      });
      const p2002Err = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "5.22.0",
      });
      mockDb.customer.update.mockRejectedValueOnce(p2002Err);

      await expect(
        service.updateCustomer(org1, "cust_101", {
          email: "collision@example.com",
        })
      ).rejects.toThrow(AppError);
    });
  });

  describe("convertLeadToContact", () => {
    it("should reject conversion when ownerId belongs to another tenant", async () => {
      mockDb.lead.findFirst.mockResolvedValue({
        id: "lead_123",
        organizationId: org1,
        name: "Lead John",
      });
      mockDb.user.findFirst.mockResolvedValue(null); // Owner not found in org1

      await expect(
        service.convertLeadToContact(org1, "admin_user", {
          leadId: "lead_123",
          ownerId: "user_from_org2",
        })
      ).rejects.toThrow(/Specified owner does not belong to this organization/);
    });

    it("should convert lead to contact and create canonical customer when none exists", async () => {
      const lead = {
        id: "lead_123",
        organizationId: org1,
        name: "Lead John",
        email: "john@lead.com",
        phone: "+15559876543",
        status: "NEW",
        assignedToId: "user_sales_1",
      };

      mockDb.lead.findFirst.mockResolvedValue(lead);
      // resolution returns no customer
      mockDb.customer.findMany.mockResolvedValue([]);
      mockDb.customer.create.mockResolvedValue({
        id: "cust_new_john",
        organizationId: org1,
        name: lead.name,
        email: lead.email,
        normalizedEmail: "john@lead.com",
        phone: lead.phone,
        normalizedPhone: "+15559876543",
        canonicalType: CustomerCanonicalType.INDIVIDUAL,
        lifecycleState: CustomerLifecycleState.QUALIFIED,
        identityConfidence: 1.0,
        ownerId: "user_sales_1",
        leadId: lead.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockDb.contact.findFirst.mockResolvedValue(null);
      mockDb.contact.create.mockResolvedValue({
        id: "contact_new_john",
        organizationId: org1,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
      });
      mockDb.customer.update.mockResolvedValue({
        id: "cust_new_john",
        organizationId: org1,
        name: lead.name,
        email: lead.email,
        normalizedEmail: "john@lead.com",
        phone: lead.phone,
        normalizedPhone: "+15559876543",
        canonicalType: CustomerCanonicalType.INDIVIDUAL,
        lifecycleState: CustomerLifecycleState.QUALIFIED,
        identityConfidence: 1.0,
        ownerId: "user_sales_1",
        contactId: "contact_new_john",
        leadId: lead.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockDb.lead.update.mockResolvedValue({
        ...lead,
        status: "WON",
      });

      const result = await service.convertLeadToContact(org1, "admin_user", {
        leadId: "lead_123",
        createDeal: true,
        dealName: "Deal for John",
        dealAmount: 5000,
      });

      expect(result.customer.id).toBe("cust_new_john");
      expect(result.contact.id).toBe("contact_new_john");
      expect(result.lead.status).toBe("WON");
      expect(mockDb.deal.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customerId: "cust_new_john",
            amount: 5000,
          }),
        })
      );
      expect(mockDb.leadStatusHistory.create).toHaveBeenCalled();
      expect(mockDb.leadActivity.create).toHaveBeenCalled();
    });

    it("should reuse existing canonical customer when lead matches existing identity", async () => {
      const lead = {
        id: "lead_456",
        organizationId: org1,
        name: "Existing Person",
        email: "existing@domain.com",
        phone: null,
        status: "NEW",
      };

      const existingCustomer = {
        id: "cust_stable_id",
        organizationId: org1,
        canonicalType: CustomerCanonicalType.INDIVIDUAL,
        name: "Existing Person",
        email: "existing@domain.com",
        normalizedEmail: "existing@domain.com",
        phone: null,
        normalizedPhone: null,
        externalId: null,
        externalSystem: null,
        ownerId: null,
        lifecycleState: CustomerLifecycleState.PROSPECT,
        identityConfidence: 1.0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      mockDb.lead.findFirst.mockResolvedValue(lead);
      mockDb.customer.findMany.mockResolvedValue([existingCustomer]);
      mockDb.customer.update.mockResolvedValue({
        ...existingCustomer,
        leadId: lead.id,
        contactId: "contact_456",
        lifecycleState: CustomerLifecycleState.QUALIFIED,
      });
      mockDb.contact.findFirst.mockResolvedValue(null);
      mockDb.contact.create.mockResolvedValue({
        id: "contact_456",
        organizationId: org1,
        name: lead.name,
        email: lead.email,
      });
      mockDb.lead.update.mockResolvedValue({
        ...lead,
        status: "WON",
      });

      const result = await service.convertLeadToContact(org1, "admin_user", {
        leadId: "lead_456",
      });

      expect(result.customer.id).toBe("cust_stable_id");
      expect(mockDb.customer.create).not.toHaveBeenCalled(); // Preserves stable customer ID without duplicating
    });
  });

  describe("convertCompanyToCustomer", () => {
    it("should reject conversion when ownerId belongs to another tenant", async () => {
      mockDb.company.findFirst.mockResolvedValue({
        id: "comp_10",
        organizationId: org1,
        name: "Acme Industries",
      });
      mockDb.user.findFirst.mockResolvedValue(null); // Owner not in org1

      await expect(
        service.convertCompanyToCustomer(org1, "admin_user", {
          companyId: "comp_10",
          ownerId: "user_from_org2",
        })
      ).rejects.toThrow(/Specified owner does not belong to this organization/);
    });

    it("should create a new canonical customer for company if none exists", async () => {
      const company = {
        id: "comp_10",
        organizationId: org1,
        name: "Acme Industries",
        website: "https://acme.org",
      };

      mockDb.company.findFirst.mockResolvedValue(company);
      mockDb.customer.findFirst.mockResolvedValue(null);
      mockDb.customer.create.mockResolvedValue({
        id: "cust_acme",
        organizationId: org1,
        name: company.name,
        companyId: company.id,
        canonicalType: CustomerCanonicalType.ORGANIZATION,
        lifecycleState: CustomerLifecycleState.ACTIVE,
        identityConfidence: 1.0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.convertCompanyToCustomer(org1, "admin_user", {
        companyId: "comp_10",
      });

      expect(result.id).toBe("cust_acme");
      expect(result.canonicalType).toBe(CustomerCanonicalType.ORGANIZATION);
      expect(result.lifecycleState).toBe(CustomerLifecycleState.ACTIVE);
    });

    it("should reuse and update existing customer when company is converted again", async () => {
      const company = {
        id: "comp_10",
        organizationId: org1,
        name: "Acme Industries",
      };

      mockDb.company.findFirst.mockResolvedValue(company);
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_existing_acme",
        organizationId: org1,
        name: company.name,
        companyId: company.id,
        canonicalType: CustomerCanonicalType.ORGANIZATION,
        lifecycleState: CustomerLifecycleState.PROSPECT,
      });
      mockDb.customer.update.mockResolvedValue({
        id: "cust_existing_acme",
        organizationId: org1,
        name: company.name,
        companyId: company.id,
        canonicalType: CustomerCanonicalType.ORGANIZATION,
        lifecycleState: CustomerLifecycleState.ACTIVE,
      });

      const result = await service.convertCompanyToCustomer(org1, "admin_user", {
        companyId: "comp_10",
        lifecycleState: CustomerLifecycleState.ACTIVE,
      });

      expect(result.id).toBe("cust_existing_acme");
      expect(mockDb.customer.create).not.toHaveBeenCalled();
    });
  });

  describe("deleteCustomer", () => {
    it("should delete customer within the tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_del",
        organizationId: org1,
      });
      mockDb.customer.delete.mockResolvedValue({ id: "cust_del" });

      const result = await service.deleteCustomer(org1, "cust_del");
      expect(result).toEqual({ success: true });
      expect(mockDb.customer.delete).toHaveBeenCalledWith({ where: { id: "cust_del" } });
    });

    it("should throw 404 when deleting customer from another tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue(null);

      await expect(service.deleteCustomer(org2, "cust_del")).rejects.toThrow(
        AppError
      );
    });
  });
});
