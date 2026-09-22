import {
  normalizeEmail,
  normalizePhone,
  normalizeExternalIdentifier,
  splitName,
  normalizeBudget,
  normalizeTags,
  computeIdentityKeys,
} from "../../src/services/lead/adapters/base.adapter";
import { leadIngestionChannelEnum } from "../../src/validators/leadIngestion.validator";

describe("Lead Ingestion - Field Normalization Engine", () => {
  describe("Email Normalization", () => {
    it("should trim whitespace and convert to lowercase", () => {
      expect(normalizeEmail("   JOHN.DOE@EXAMPLE.COM   ")).toBe("john.doe@example.com");
      expect(normalizeEmail("Jane.Smith+test@domain.co.uk")).toBe("jane.smith+test@domain.co.uk");
    });

    it("should return null for empty or invalid email formats", () => {
      expect(normalizeEmail("")).toBeNull();
      expect(normalizeEmail("   ")).toBeNull();
      expect(normalizeEmail(null)).toBeNull();
      expect(normalizeEmail(undefined)).toBeNull();
      expect(normalizeEmail("invalid-email-no-at")).toBeNull();
      expect(normalizeEmail("missing@domain")).toBeNull();
      expect(normalizeEmail("@nodomain.com")).toBeNull();
    });

    it("should reject non-string inputs safely", () => {
      expect(normalizeEmail(12345 as any)).toBeNull();
      expect(normalizeEmail({} as any)).toBeNull();
    });
  });

  describe("Phone Normalization (ITU-T E.164)", () => {
    it("should format standard international numbers with leading +", () => {
      expect(normalizePhone("+1 (555) 019-2834")).toBe("+15550192834");
      expect(normalizePhone("+44 20 7946 0912")).toBe("+442079460912");
      expect(normalizePhone("+91 98765 43210")).toBe("+919876543210");
    });

    it("should convert international prefix '00' to '+'", () => {
      expect(normalizePhone("00442079460912")).toBe("+442079460912");
      expect(normalizePhone("0015550192834")).toBe("+15550192834");
    });

    it("should handle digits-only phone numbers without leading plus", () => {
      expect(normalizePhone("9876543210")).toBe("9876543210");
      expect(normalizePhone("15550192834")).toBe("15550192834");
    });

    it("should return null for invalid phone numbers (too short < 7 or too long > 15 digits)", () => {
      expect(normalizePhone("12345")).toBeNull();
      expect(normalizePhone("123456")).toBeNull();
      expect(normalizePhone("1234567890123456")).toBeNull();
      expect(normalizePhone("abc-defg")).toBeNull();
      expect(normalizePhone("")).toBeNull();
      expect(normalizePhone(null)).toBeNull();
      expect(normalizePhone(undefined)).toBeNull();
    });
  });

  describe("Name Parsing and Splitting", () => {
    it("should split full name into first and last name while preserving case", () => {
      const result = splitName("Alexander Hamilton");
      expect(result).toEqual({
        name: "Alexander Hamilton",
        firstName: "Alexander",
        lastName: "Hamilton",
      });
    });

    it("should handle single name without crashing", () => {
      const result = splitName("Cher");
      expect(result).toEqual({
        name: "Cher",
        firstName: "Cher",
        lastName: null,
      });
    });

    it("should handle multi-part names", () => {
      const result = splitName("Martin Luther King Jr.");
      expect(result).toEqual({
        name: "Martin Luther King Jr.",
        firstName: "Martin",
        lastName: "Luther King Jr.",
      });
    });

    it("should use fallback for missing or empty names", () => {
      expect(splitName(null, "Fallback Name")).toEqual({
        name: "Fallback Name",
        firstName: null,
        lastName: null,
      });
      expect(splitName("   ", "Fallback Name")).toEqual({
        name: "Fallback Name",
        firstName: null,
        lastName: null,
      });
    });
  });

  describe("Budget Normalization", () => {
    it("should parse numeric and string budgets correctly", () => {
      expect(normalizeBudget(50000)).toBe(50000);
      expect(normalizeBudget("50000")).toBe(50000);
      expect(normalizeBudget("$45,000.50")).toBe(45000.5);
      expect(normalizeBudget("₹ 1,50,000")).toBe(150000);
    });

    it("should return null for null, undefined, empty, or negative values", () => {
      expect(normalizeBudget(null)).toBeNull();
      expect(normalizeBudget(undefined)).toBeNull();
      expect(normalizeBudget("")).toBeNull();
      expect(normalizeBudget(-100)).toBeNull();
      expect(normalizeBudget("N/A")).toBeNull();
    });
  });

  describe("Tags Normalization", () => {
    it("should deduplicate and trim tags from array", () => {
      expect(normalizeTags([" Enterprise ", "Enterprise", "High-Priority ", ""])).toEqual([
        "Enterprise",
        "High-Priority",
      ]);
    });

    it("should parse comma-separated tags string", () => {
      expect(normalizeTags("Enterprise, Inbound, High-Priority")).toEqual([
        "Enterprise",
        "Inbound",
        "High-Priority",
      ]);
    });

    it("should return empty array for empty inputs", () => {
      expect(normalizeTags(null)).toEqual([]);
      expect(normalizeTags(undefined)).toEqual([]);
      expect(normalizeTags([])).toEqual([]);
    });
  });

  describe("Channel Enum Enforcement", () => {
    it("should accept valid supported channels", () => {
      const validChannels = [
        "FORMS",
        "WEBSITE",
        "CHAT",
        "CALLS",
        "WHATSAPP",
        "REFERRALS",
        "IMPORTS",
      ];
      validChannels.forEach((ch) => {
        expect(leadIngestionChannelEnum.parse(ch)).toBe(ch);
      });
    });

    it("should reject unsupported arbitrary channel strings", () => {
      expect(() => leadIngestionChannelEnum.parse("UNKNOWN_CHANNEL")).toThrow();
      expect(() => leadIngestionChannelEnum.parse("TWITTER")).toThrow();
      expect(() => leadIngestionChannelEnum.parse("")).toThrow();
    });
  });

  describe("Identity Keys Generation", () => {
    it("should generate deterministic SHA-256 dedupe keys", () => {
      const key1 = computeIdentityKeys("org_1", "FORMS", "sub_101", "test@example.com", "+15550199");
      const key2 = computeIdentityKeys("org_1", "FORMS", "sub_101", "test@example.com", "+15550199");
      expect(key1.dedupeKey).toBe(key2.dedupeKey);
      expect(key1.emailKey).toBe("test@example.com");
      expect(key1.phoneKey).toBe("+15550199");
      expect(key1.externalKey).toBe("forms:sub_101");
    });

    it("should generate different dedupe keys for different tenants", () => {
      const keyOrgA = computeIdentityKeys("org_A", "FORMS", "sub_101", "test@example.com", "+15550199");
      const keyOrgB = computeIdentityKeys("org_B", "FORMS", "sub_101", "test@example.com", "+15550199");
      expect(keyOrgA.dedupeKey).not.toBe(keyOrgB.dedupeKey);
    });

    it("should ensure two legitimate leads from the same organization/channel without email, phone, or external ID produce different dedupe keys and are not incorrectly deduplicated", () => {
      const lead1Keys = computeIdentityKeys("org_1", "WEBSITE", null, null, null);
      const lead2Keys = computeIdentityKeys("org_1", "WEBSITE", null, null, null);

      expect(lead1Keys.dedupeKey).toBeDefined();
      expect(lead2Keys.dedupeKey).toBeDefined();
      expect(lead1Keys.dedupeKey).not.toBe(lead2Keys.dedupeKey);
    });

    it("should produce identical dedupe keys for retried events when eventId is provided for leads without email/phone/sourceId", () => {
      const retry1Keys = computeIdentityKeys("org_1", "CALLS", null, null, null, "evt_call_retry_999");
      const retry2Keys = computeIdentityKeys("org_1", "CALLS", null, null, null, "evt_call_retry_999");

      expect(retry1Keys.dedupeKey).toBe(retry2Keys.dedupeKey);
    });

    it("should produce different dedupe keys for different eventIds for leads without email/phone/sourceId", () => {
      const evt1Keys = computeIdentityKeys("org_1", "CALLS", null, null, null, "evt_call_101");
      const evt2Keys = computeIdentityKeys("org_1", "CALLS", null, null, null, "evt_call_102");

      expect(evt1Keys.dedupeKey).not.toBe(evt2Keys.dedupeKey);
    });
  });
});
