import { Prisma } from "@prisma/client";
import {
  toDecimal,
  toMoney,
  toRate,
  roundMoney,
  toPaise,
  fromPaise,
  addMoney,
  subMoney,
  mulMoney,
  divMoney,
  sumMoney,
  percentMoney,
  calculateLineItem,
  serializeMoney,
  formatMoney,
  isEqual,
  isGreaterThan,
  isLessThan,
  isZero,
  isPositive,
  isNegative,
} from "../shared/utils/money";

describe("Stage 2: Monetary Domain Engine", () => {
  // =========================================================================
  // 1. FLOATING-POINT PRECISION TESTS
  // =========================================================================
  describe("1. Floating-Point Precision vs Binary IEEE 754", () => {
    it("eliminates binary representation drift: 0.1 + 0.2 === 0.30", () => {
      // In standard JavaScript, 0.1 + 0.2 === 0.30000000000000004
      expect(0.1 + 0.2).not.toBe(0.3);

      const result = addMoney(0.1, 0.2);
      expect(result.toString()).toBe("0.3");
      expect(result.toFixed(2)).toBe("0.30");
      expect(isEqual(result, "0.30")).toBe(true);
    });

    it("accurately handles repeating fractions without cumulative rounding loss", () => {
      // 10 / 3 = 3.3333...
      const third = divMoney(10, 3, 4);
      expect(third.toString()).toBe("3.3333");

      // Adding 0.05 + 0.05 + 0.05
      const sum = sumMoney([0.05, 0.05, 0.05]);
      expect(sum.toString()).toBe("0.15");
    });

    it("sums an array of fractional decimals with absolute precision", () => {
      const items = ["10.25", "20.50", "30.15", "0.10"];
      const total = sumMoney(items);
      expect(total.toString()).toBe("61");
      expect(total.toFixed(2)).toBe("61.00");
    });
  });

  // =========================================================================
  // 2. ROUND_HALF_UP PRECISION
  // =========================================================================
  describe("2. Consistent Currency Precision & ROUND_HALF_UP Rounding", () => {
    it("rounds half-values upwards at 2 decimal places (ROUND_HALF_UP)", () => {
      expect(roundMoney("10.005").toString()).toBe("10.01");
      expect(roundMoney("10.0051").toString()).toBe("10.01");
      expect(roundMoney("10.0049").toString()).toBe("10");
      expect(roundMoney("10.004").toString()).toBe("10");
    });

    it("rounds unit prices and rates to 4 decimal places with toRate()", () => {
      const rate = toRate("0.18556");
      expect(rate.toString()).toBe("0.1856");

      const preciseUnitPrice = toRate(1.23454);
      expect(preciseUnitPrice.toString()).toBe("1.2345");
    });

    it("rounds negative monetary values symmetrically", () => {
      expect(roundMoney("-10.005").toString()).toBe("-10.01");
      expect(roundMoney("-10.004").toString()).toBe("-10");
    });
  });

  // =========================================================================
  // 3. INR & PAISE CONVERSIONS (GATEWAY INTERACTION)
  // =========================================================================
  describe("3. INR & Paise Minor Unit Conversions", () => {
    it("converts 19.99 INR to exactly 1999 paise without floating point truncation", () => {
      // In native JS: 19.99 * 100 === 1998.9999999999998
      expect(19.99 * 100).not.toBe(1999);

      const paise = toPaise(19.99);
      expect(paise).toBe(1999);
      expect(Number.isInteger(paise)).toBe(true);
    });

    it("converts small and large currency amounts accurately to paise", () => {
      expect(toPaise("0.01")).toBe(1);
      expect(toPaise("100.50")).toBe(10050);
      expect(toPaise(50000)).toBe(5000000);
      expect(toPaise("9999999.99")).toBe(999999999);
    });

    it("converts integer paise back to INR Decimal with 2 decimal places", () => {
      const inr1 = fromPaise(1999);
      expect(inr1.toFixed(2)).toBe("19.99");

      const inr2 = fromPaise(1);
      expect(inr2.toFixed(2)).toBe("0.01");

      const inr3 = fromPaise(10050);
      expect(inr3.toFixed(2)).toBe("100.50");
    });
  });

  // =========================================================================
  // 4. TAX & DISCOUNT CALCULATIONS
  // =========================================================================
  describe("4. Tax and Fractional Discount Calculations", () => {
    it("calculates 18% standard GST accurately", () => {
      const tax = percentMoney(100, 18);
      expect(tax.toFixed(2)).toBe("18.00");

      // Fractional tax: 18% of 19.99 = 3.5982 -> rounds to 3.60
      const fractionalTax = percentMoney("19.99", 18);
      expect(fractionalTax.toFixed(2)).toBe("3.60");
    });

    it("supports multiple tax brackets (0%, 5%, 12%, 18%, 28%)", () => {
      const base = "250.00";
      expect(percentMoney(base, 0).toFixed(2)).toBe("0.00");
      expect(percentMoney(base, 5).toFixed(2)).toBe("12.50");
      expect(percentMoney(base, 12).toFixed(2)).toBe("30.00");
      expect(percentMoney(base, 18).toFixed(2)).toBe("45.00");
      expect(percentMoney(base, 28).toFixed(2)).toBe("70.00");
    });

    it("calculates full line item breakdown with quantity, discounts, and taxes", () => {
      // 3 items @ Rs. 19.99 each = Rs. 59.97
      // 10% discount on 59.97 = Rs. 5.997 -> rounds to Rs. 6.00
      // Net amount = 59.97 - 6.00 = Rs. 53.97
      // 18% tax on 53.97 = Rs. 9.7146 -> rounds to Rs. 9.71
      // Total amount = 53.97 + 9.71 = Rs. 63.68
      const line = calculateLineItem(3, "19.99", 18, 10);

      expect(line.baseAmount.toFixed(2)).toBe("59.97");
      expect(line.discountAmount.toFixed(2)).toBe("6.00");
      expect(line.netAmount.toFixed(2)).toBe("53.97");
      expect(line.taxAmount.toFixed(2)).toBe("9.71");
      expect(line.totalAmount.toFixed(2)).toBe("63.68");
    });

    it("handles zero tax and zero discount line items cleanly", () => {
      const line = calculateLineItem(5, "100.00", 0, 0);

      expect(line.baseAmount.toFixed(2)).toBe("500.00");
      expect(line.discountAmount.toFixed(2)).toBe("0.00");
      expect(line.netAmount.toFixed(2)).toBe("500.00");
      expect(line.taxAmount.toFixed(2)).toBe("0.00");
      expect(line.totalAmount.toFixed(2)).toBe("500.00");
    });
  });

  // =========================================================================
  // 5. SAFE SERIALIZATION FOR API RESPONSES
  // =========================================================================
  describe("5. Safe Serialization for Frontend Responses", () => {
    it("serializes Prisma.Decimal to standard JavaScript number for frontend compatibility", () => {
      const dec = new Prisma.Decimal("1500.50");
      const serialized = serializeMoney(dec);

      expect(typeof serialized).toBe("number");
      expect(serialized).toBe(1500.5);
    });

    it("serializes strings and numbers safely", () => {
      expect(serializeMoney("99.99")).toBe(99.99);
      expect(serializeMoney(42.123)).toBe(42.12);
    });

    it("returns null for null and undefined inputs", () => {
      expect(serializeMoney(null)).toBeNull();
      expect(serializeMoney(undefined)).toBeNull();
    });
  });

  // =========================================================================
  // 6. COMPARISONS & VALIDATION
  // =========================================================================
  describe("6. Monetary Comparisons & Validations", () => {
    it("correctly evaluates greater than, less than, and equality", () => {
      expect(isEqual("10.00", 10)).toBe(true);
      expect(isGreaterThan("10.01", "10.00")).toBe(true);
      expect(isLessThan("9.99", "10.00")).toBe(true);
      expect(isZero("0.00")).toBe(true);
      expect(isPositive("0.01")).toBe(true);
      expect(isNegative("-0.01")).toBe(true);
    });

    it("throws a descriptive error when dividing by zero", () => {
      expect(() => divMoney(100, 0)).toThrow(/Division by zero/);
    });

    it("throws a descriptive error for invalid inputs", () => {
      expect(() => toDecimal("not-a-number")).toThrow(/Cannot convert invalid string/);
      expect(() => toDecimal(NaN)).toThrow(/Cannot convert non-finite number/);
      expect(() => toDecimal(Infinity)).toThrow(/Cannot convert non-finite number/);
      expect(() => calculateLineItem(-1, "100")).toThrow(/Quantity cannot be negative/);
    });

    it("formats amounts cleanly for user display", () => {
      expect(formatMoney("1500.50")).toContain("1,500.50");
      expect(formatMoney(100, "USD")).toContain("USD 100.00");
    });
  });
});
