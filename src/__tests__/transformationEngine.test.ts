import { TransformationEngine, TransformationConfig } from "../integrations/transformationEngine";
import { AppError } from "../shared/error";

describe("Safe Transformation Engine Unit, Determinism & Security Tests", () => {
  describe("1. String Transformations (trim, uppercase, lowercase)", () => {
    it("should trim whitespace from both sides of a string", () => {
      expect(TransformationEngine.execute({ type: "trim" }, "  John Doe  ")).toBe("John Doe");
      expect(TransformationEngine.execute({ type: "trim" }, "   lead")).toBe("lead");
      expect(TransformationEngine.execute({ type: "trim" }, "trail   ")).toBe("trail");
      expect(TransformationEngine.execute({ type: "trim" }, "")).toBe("");
      expect(TransformationEngine.execute({ type: "trim" }, null)).toBeNull();
      expect(TransformationEngine.execute({ type: "trim" }, undefined)).toBeUndefined();
      expect(TransformationEngine.execute({ type: "trim" }, 12345)).toBe("12345");
    });

    it("should convert strings to uppercase", () => {
      expect(TransformationEngine.execute({ type: "uppercase" }, "john")).toBe("JOHN");
      expect(TransformationEngine.execute({ type: "uppercase" }, "John Doe")).toBe("JOHN DOE");
      expect(TransformationEngine.execute({ type: "uppercase" }, "ALREADY_UPPER")).toBe("ALREADY_UPPER");
      expect(TransformationEngine.execute({ type: "uppercase" }, "")).toBe("");
      expect(TransformationEngine.execute({ type: "uppercase" }, null)).toBeNull();
      expect(TransformationEngine.execute({ type: "uppercase" }, undefined)).toBeUndefined();
    });

    it("should convert strings to lowercase", () => {
      expect(TransformationEngine.execute({ type: "lowercase" }, "JOHN")).toBe("john");
      expect(TransformationEngine.execute({ type: "lowercase" }, "John Doe")).toBe("john doe");
      expect(TransformationEngine.execute({ type: "lowercase" }, "already_lower")).toBe("already_lower");
      expect(TransformationEngine.execute({ type: "lowercase" }, "")).toBe("");
      expect(TransformationEngine.execute({ type: "lowercase" }, null)).toBeNull();
      expect(TransformationEngine.execute({ type: "lowercase" }, undefined)).toBeUndefined();
    });
  });

  describe("2. Date Parsing and Formatting (date_format)", () => {
    it("should format ISO date strings into yyyy-MM-dd deterministically", () => {
      const config: TransformationConfig = {
        type: "date_format",
        outputFormat: "yyyy-MM-dd",
      };
      expect(TransformationEngine.execute(config, "2026-01-15T10:30:00Z")).toBe("2026-01-15");
    });

    it("should format ISO date strings into dd/MM/yyyy", () => {
      const config: TransformationConfig = {
        type: "date_format",
        outputFormat: "dd/MM/yyyy",
      };
      expect(TransformationEngine.execute(config, "2026-01-15T00:00:00.000Z")).toBe("15/01/2026");
    });

    it("should format custom inputFormat dd/MM/yyyy into yyyy-MM-dd", () => {
      const config: TransformationConfig = {
        type: "date_format",
        inputFormat: "dd/MM/yyyy",
        outputFormat: "yyyy-MM-dd",
      };
      expect(TransformationEngine.execute(config, "25/12/2025")).toBe("2025-12-25");
    });

    it("should handle numeric timestamp inputs", () => {
      const config: TransformationConfig = {
        type: "date_format",
        outputFormat: "yyyy-MM-dd",
      };
      const ts = Date.UTC(2026, 7, 30, 0, 0, 0);
      expect(TransformationEngine.execute(config, ts)).toBe("2026-08-30");
    });

    it("should throw error on invalid date inputs", () => {
      const config: TransformationConfig = {
        type: "date_format",
        outputFormat: "yyyy-MM-dd",
      };
      expect(() => TransformationEngine.execute(config, "not-a-date")).toThrow(AppError);
    });

    it("should throw error if outputFormat is missing", () => {
      const config: any = { type: "date_format" };
      expect(() => TransformationEngine.execute(config, "2026-01-15")).toThrow(AppError);
    });
  });

  describe("3. Phone Normalization (phone_normalize)", () => {
    it("should normalize US numbers to E164 format (+1...)", () => {
      const config: TransformationConfig = {
        type: "phone_normalize",
        defaultCountry: "US",
        format: "E164",
      };
      expect(TransformationEngine.execute(config, "(555) 010-1234")).toBe("+15550101234");
      expect(TransformationEngine.execute(config, "555-010-1234")).toBe("+15550101234");
      expect(TransformationEngine.execute(config, "555.010.1234")).toBe("+15550101234");
    });

    it("should normalize Indian numbers to E164 format (+91...)", () => {
      const config: TransformationConfig = {
        type: "phone_normalize",
        defaultCountry: "IN",
        format: "E164",
      };
      expect(TransformationEngine.execute(config, "9876543210")).toBe("+919876543210");
    });

    it("should preserve existing international + prefix", () => {
      const config: TransformationConfig = {
        type: "phone_normalize",
        format: "E164",
      };
      expect(TransformationEngine.execute(config, "+44 20 7123 4567")).toBe("+442071234567");
    });

    it("should support DIGITS only output format", () => {
      const config: TransformationConfig = {
        type: "phone_normalize",
        format: "DIGITS",
      };
      expect(TransformationEngine.execute(config, "+1 (555) 010-1234")).toBe("15550101234");
    });

    it("should support NATIONAL formatted output", () => {
      const config: TransformationConfig = {
        type: "phone_normalize",
        format: "NATIONAL",
      };
      expect(TransformationEngine.execute(config, "5550101234")).toBe("(555) 010-1234");
    });

    it("should reject invalid phone digit counts", () => {
      const config: TransformationConfig = {
        type: "phone_normalize",
      };
      expect(() => TransformationEngine.execute(config, "123")).toThrow(AppError);
      expect(() => TransformationEngine.execute(config, "12345678901234567890")).toThrow(AppError);
    });
  });

  describe("4. Split Transformation (split)", () => {
    it("should split string by delimiter into an array", () => {
      const config: TransformationConfig = {
        type: "split",
        delimiter: " ",
      };
      expect(TransformationEngine.execute(config, "John Doe")).toEqual(["John", "Doe"]);
    });

    it("should extract specific item by index", () => {
      const configFirst: TransformationConfig = {
        type: "split",
        delimiter: " ",
        index: 0,
      };
      expect(TransformationEngine.execute(configFirst, "John Doe")).toBe("John");

      const configLast: TransformationConfig = {
        type: "split",
        delimiter: " ",
        index: 1,
      };
      expect(TransformationEngine.execute(configLast, "John Doe")).toBe("Doe");
    });

    it("should return null if index is out of bounds", () => {
      const config: TransformationConfig = {
        type: "split",
        delimiter: ",",
        index: 5,
      };
      expect(TransformationEngine.execute(config, "a,b")).toBeNull();
    });

    it("should throw error if delimiter is missing", () => {
      const config: any = { type: "split" };
      expect(() => TransformationEngine.execute(config, "test")).toThrow(AppError);
    });
  });

  describe("5. Combine Transformation (combine)", () => {
    it("should join array of strings by separator", () => {
      const config: TransformationConfig = {
        type: "combine",
        separator: " ",
      };
      expect(TransformationEngine.execute(config, ["John", "Doe"])).toBe("John Doe");
      expect(TransformationEngine.execute(config, ["A", "B", "C"])).toBe("A B C");
    });

    it("should filter out null, undefined, and empty string elements", () => {
      const config: TransformationConfig = {
        type: "combine",
        separator: ", ",
      };
      expect(TransformationEngine.execute(config, ["Street 1", null, "City", "", undefined, "Country"])).toBe(
        "Street 1, City, Country"
      );
    });

    it("should handle single item arrays and empty arrays", () => {
      const config: TransformationConfig = {
        type: "combine",
        separator: " ",
      };
      expect(TransformationEngine.execute(config, ["Single"])).toBe("Single");
      expect(TransformationEngine.execute(config, [])).toBe("");
    });
  });

  describe("6. Default Value Transformation (default)", () => {
    it("should return default value when input is null, undefined, or empty string", () => {
      const config: TransformationConfig = {
        type: "default",
        value: "N/A",
      };
      expect(TransformationEngine.execute(config, null)).toBe("N/A");
      expect(TransformationEngine.execute(config, undefined)).toBe("N/A");
      expect(TransformationEngine.execute(config, "")).toBe("N/A");
    });

    it("should preserve valid inputs including 0 and false", () => {
      const config: TransformationConfig = {
        type: "default",
        value: "Default",
      };
      expect(TransformationEngine.execute(config, "Existing")).toBe("Existing");
      expect(TransformationEngine.execute(config, 0)).toBe(0);
      expect(TransformationEngine.execute(config, false)).toBe(false);
    });
  });

  describe("7. Determinism & Idempotency", () => {
    it("should return exact identical results across 50 consecutive runs for all transformations", () => {
      const cases: { config: TransformationConfig; input: any }[] = [
        { config: { type: "trim" }, input: "   determinism test   " },
        { config: { type: "uppercase" }, input: "repeatable string" },
        { config: { type: "lowercase" }, input: "REPEATABLE STRING" },
        { config: { type: "date_format", outputFormat: "yyyy-MM-dd" }, input: "2026-09-01T12:00:00Z" },
        { config: { type: "phone_normalize", defaultCountry: "US" }, input: "(555) 123-4567" },
        { config: { type: "split", delimiter: ",", index: 1 }, input: "first,second,third" },
        { config: { type: "combine", separator: "-" }, input: ["2026", "09", "01"] },
        { config: { type: "default", value: "Constant" }, input: null },
      ];

      for (const { config, input } of cases) {
        const first = TransformationEngine.execute(config, input);
        for (let i = 0; i < 50; i++) {
          const run = TransformationEngine.execute(config, input);
          expect(run).toEqual(first);
        }
      }
    });
  });

  describe("8. Security & Zero Arbitrary Code Execution", () => {
    it("should reject eval or code execution transformation configurations", () => {
      const maliciousConfigs: any[] = [
        { type: "eval", code: "process.exit()" },
        { type: "Function", code: "return 42" },
        { type: "javascript", code: "console.log('pwned')" },
        { type: "custom_script", script: "rm -rf /" },
        { type: "vm_run", expression: "1+1" },
      ];

      for (const config of maliciousConfigs) {
        expect(() => TransformationEngine.execute(config, "test input")).toThrow(AppError);
        try {
          TransformationEngine.execute(config, "test input");
        } catch (err: any) {
          expect(err.code).toBe("UNSUPPORTED_TRANSFORMATION");
        }
      }
    });

    it("should treat JavaScript expressions in default values as plain literal data", () => {
      const config: TransformationConfig = {
        type: "default",
        value: "eval(1 + 1)",
      };
      const result = TransformationEngine.execute(config, null);
      expect(result).toBe("eval(1 + 1)"); // Literal string, never evaluated
    });
  });

  describe("9. Preview Utility", () => {
    it("should return before/after preview object", () => {
      const preview = TransformationEngine.preview(
        { type: "uppercase" },
        "hello world"
      );
      expect(preview).toEqual({
        transformation: { type: "uppercase" },
        before: "hello world",
        after: "HELLO WORLD",
      });
    });
  });
});

