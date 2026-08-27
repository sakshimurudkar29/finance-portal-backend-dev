import { CustomerService } from "../src/services/customerService";
import { AppError } from "../src/shared/error";

describe("Customer Preferences, Consent & Ownership Unit Tests", () => {
  const org1 = "org_pref_alpha";
  const org2 = "org_pref_beta";

  let service: CustomerService;
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      customer: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      user: {
        findFirst: jest.fn(),
      },
    };

    service = new CustomerService(mockDb as any);
  });

  describe("Customer Preferences & Consent", () => {
    it("should get customer preferences for tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_pref_1",
        organizationId: org1,
        language: "en-US",
        timezone: "America/New_York",
        preferredChannel: "EMAIL",
        consentStatus: "OPTED_IN",
        doNotContact: false,
        importantDates: { renewalDate: "2027-01-01" },
        preferences: { newsletter: true },
        updatedAt: new Date(),
      });

      const prefs = await service.getCustomerPreferences(org1, "cust_pref_1");
      expect(prefs.customerId).toBe("cust_pref_1");
      expect(prefs.language).toBe("en-US");
      expect(prefs.timezone).toBe("America/New_York");
      expect(prefs.doNotContact).toBe(false);
    });

    it("should reject get preferences for customer in another tenant with 404", async () => {
      mockDb.customer.findFirst.mockResolvedValue(null);

      await expect(service.getCustomerPreferences(org1, "cust_in_org2")).rejects.toThrow(AppError);
    });

    it("should update preferences and consent settings", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_pref_1",
        organizationId: org1,
        doNotContact: false,
      });

      mockDb.customer.update.mockResolvedValue({
        id: "cust_pref_1",
        organizationId: org1,
        language: "es",
        timezone: "Europe/Madrid",
        preferredChannel: "WHATSAPP",
        consentStatus: "OPTED_OUT",
        doNotContact: true,
        importantDates: null,
        preferences: { promoOptIn: false },
        updatedAt: new Date(),
      });

      const updated = await service.updateCustomerPreferences(org1, "cust_pref_1", {
        language: "es",
        timezone: "Europe/Madrid",
        preferredChannel: "WHATSAPP",
        consentStatus: "OPTED_OUT",
        doNotContact: true,
      });

      expect(updated.language).toBe("es");
      expect(updated.doNotContact).toBe(true);
      expect(updated.preferredChannel).toBe("WHATSAPP");
    });
  });

  describe("Consent & doNotContact Enforcement", () => {
    it("should throw error and block outbound action when doNotContact is true", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_dnc",
        organizationId: org1,
        name: "No Contact Person",
        doNotContact: true,
      });

      await expect(
        service.assertCanContactCustomer(org1, "cust_dnc")
      ).rejects.toThrow(/Outbound communication blocked/);
    });

    it("should allow outbound action when doNotContact is false", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_allowed",
        organizationId: org1,
        name: "Contact Allowed Person",
        doNotContact: false,
      });

      await expect(
        service.assertCanContactCustomer(org1, "cust_allowed")
      ).resolves.toBeUndefined();
    });
  });

  describe("Customer Ownership", () => {
    it("should update owner, team, and account plan within tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_own_1",
        organizationId: org1,
      });
      mockDb.user.findFirst.mockResolvedValue({
        id: "user_sales_10",
        organizationId: org1,
      });

      mockDb.customer.update.mockResolvedValue({
        id: "cust_own_1",
        organizationId: org1,
        canonicalType: "INDIVIDUAL",
        name: "Alice",
        ownerId: "user_sales_10",
        team: "Strategic Accounts",
        accountPlan: "ENTERPRISE_GOLD",
        owner: { id: "user_sales_10", name: "Sales Rep", email: "rep@zyoris.com" },
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.updateCustomerOwnership(org1, "cust_own_1", {
        ownerId: "user_sales_10",
        team: "Strategic Accounts",
        accountPlan: "ENTERPRISE_GOLD",
      });

      expect(result.ownerId).toBe("user_sales_10");
      expect(result.team).toBe("Strategic Accounts");
      expect(result.accountPlan).toBe("ENTERPRISE_GOLD");
    });

    it("should reject ownership assignment when owner belongs to another tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_own_1",
        organizationId: org1,
      });
      mockDb.user.findFirst.mockResolvedValue(null); // Owner not found in org1

      await expect(
        service.updateCustomerOwnership(org1, "cust_own_1", {
          ownerId: "user_from_org2",
        })
      ).rejects.toThrow(/Specified owner does not belong to this organization/);
    });

    it("should reject invalid language tag longer than 35 characters", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_pref_1",
        organizationId: org1,
      });

      await expect(
        service.updateCustomerPreferences(org1, "cust_pref_1", {
          language: "a".repeat(36),
        })
      ).rejects.toThrow(/Invalid language tag/);
    });

    it("should reject invalid timezone string longer than 64 characters", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_pref_1",
        organizationId: org1,
      });

      await expect(
        service.updateCustomerPreferences(org1, "cust_pref_1", {
          timezone: "t".repeat(65),
        })
      ).rejects.toThrow(/Invalid timezone string/);
    });

    it("should block outbound action by email/phone when matching customer has doNotContact true", async () => {
      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_dnc_email",
        organizationId: org1,
        name: "Do Not Email Me",
        doNotContact: true,
      });

      await expect(
        service.assertCanContactCustomer(org1, { email: "dnc@example.com" })
      ).rejects.toThrow(/Outbound communication blocked/);
    });
  });
});