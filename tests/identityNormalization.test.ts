import {
  normalizeEmail,
  normalizePhone,
  normalizeExternalIdentifier,
} from "../src/utils/identityNormalization";

describe("Identity Normalization Utilities", () => {
  describe("normalizeEmail", () => {
    it("should trim and lowercase standard email addresses", () => {
      expect(normalizeEmail("  John.Doe@Example.COM  ")).toBe("john.doe@example.com");
      expect(normalizeEmail("USER+tag@DOMAIN.org")).toBe("user+tag@domain.org");
    });

    it("should return null for invalid or empty email addresses", () => {
      expect(normalizeEmail("")).toBeNull();
      expect(normalizeEmail("   ")).toBeNull();
      expect(normalizeEmail(null)).toBeNull();
      expect(normalizeEmail(undefined)).toBeNull();
      expect(normalizeEmail("invalid-email")).toBeNull();
      expect(normalizeEmail("@domain.com")).toBeNull();
      expect(normalizeEmail("user@")).toBeNull();
    });
  });

  describe("normalizePhone", () => {
    it("should strip formatting and preserve international + prefix", () => {
      expect(normalizePhone("+1 (555) 019-2834")).toBe("+15550192834");
      expect(normalizePhone("+44 20 7946 0958")).toBe("+442079460958");
      expect(normalizePhone("+91-98765-43210")).toBe("+919876543210");
    });

    it("should convert 00 international prefix to +", () => {
      expect(normalizePhone("001 555 123 4567")).toBe("+15551234567");
      expect(normalizePhone("0044 1234567890")).toBe("+441234567890");
    });

    it("should normalize numbers without leading + to plain digits", () => {
      expect(normalizePhone(" (555) 123-4567 ")).toBe("5551234567");
      expect(normalizePhone("9876543210")).toBe("9876543210");
    });

    it("should return null for invalid or empty phone numbers", () => {
      expect(normalizePhone("")).toBeNull();
      expect(normalizePhone("   ")).toBeNull();
      expect(normalizePhone(null)).toBeNull();
      expect(normalizePhone(undefined)).toBeNull();
      expect(normalizePhone("123")).toBeNull(); // Less than 7 digits
      expect(normalizePhone("12345678901234567890")).toBeNull(); // Over 15 digits
      expect(normalizePhone("abc-def-ghij")).toBeNull();
    });
  });

  describe("normalizeExternalIdentifier", () => {
    it("should lowercase externalSystem and trim externalId", () => {
      const result = normalizeExternalIdentifier("  Stripe  ", "  cus_98765ABC  ");
      expect(result).toEqual({
        system: "stripe",
        id: "cus_98765ABC",
      });
    });

    it("should handle null and empty inputs safely", () => {
      expect(normalizeExternalIdentifier(null, null)).toEqual({
        system: null,
        id: null,
      });
      expect(normalizeExternalIdentifier("", "")).toEqual({
        system: null,
        id: null,
      });
    });
  });
});
