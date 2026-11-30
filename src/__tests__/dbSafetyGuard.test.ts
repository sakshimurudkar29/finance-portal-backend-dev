import {
  checkDatabaseSafety,
  assertIsolatedDatabase,
  UnsafeDatabaseError,
} from "../lib/dbSafetyGuard";

describe("Database Safety Guard", () => {
  describe("checkDatabaseSafety()", () => {
    it("rejects undefined or empty database URLs", () => {
      const result = checkDatabaseSafety("");
      expect(result.isSafe).toBe(false);
      expect(result.reason).toContain("No DATABASE_URL provided");
    });

    it("rejects malformed database URLs", () => {
      const result = checkDatabaseSafety("not-a-valid-url");
      expect(result.isSafe).toBe(false);
      expect(result.reason).toContain("Malformed database URL");
    });

    it("blocks Neon production/shared database URLs", () => {
      const neonUrl = "postgresql://user:pass@ep-cool-fog-123456.us-east-2.aws.neon.tech/neondb?sslmode=require";
      const result = checkDatabaseSafety(neonUrl);
      expect(result.isSafe).toBe(false);
      expect(result.reason).toContain("matches banned remote provider pattern 'neon.tech'");
      expect(result.host).toContain("neon.tech");
    });

    it("blocks AWS RDS database URLs", () => {
      const awsUrl = "postgresql://admin:secret@zyoris-prod.c123456789.us-east-1.rds.amazonaws.com:5432/zyoris_db";
      const result = checkDatabaseSafety(awsUrl);
      expect(result.isSafe).toBe(false);
      expect(result.reason).toContain("matches banned remote provider pattern");
    });

    it("blocks Supabase and other cloud database URLs", () => {
      const supabaseUrl = "postgresql://postgres:secret@db.xyz.supabase.co:5432/postgres";
      const result = checkDatabaseSafety(supabaseUrl);
      expect(result.isSafe).toBe(false);
      expect(result.reason).toContain("matches banned remote provider pattern 'supabase.co'");
    });

    it("blocks remote public IP addresses", () => {
      const remoteIpUrl = "postgresql://user:pass@192.168.1.100:5432/zyoris";
      const result = checkDatabaseSafety(remoteIpUrl);
      expect(result.isSafe).toBe(false);
      expect(result.reason).toContain("not a permitted isolated local host");
    });

    it("approves isolated local container database on localhost (port 5433)", () => {
      const localUrl = "postgresql://test:test@localhost:5433/zyoris_test";
      const result = checkDatabaseSafety(localUrl);
      expect(result.isSafe).toBe(true);
      expect(result.reason).toContain("verified as an isolated local development/test instance");
      expect(result.host).toBe("localhost");
      expect(result.port).toBe("5433");
      expect(result.database).toBe("zyoris_test");
    });

    it("approves isolated local container database on 127.0.0.1", () => {
      const localIpUrl = "postgresql://postgres:postgres@127.0.0.1:5432/zyoris_test";
      const result = checkDatabaseSafety(localIpUrl);
      expect(result.isSafe).toBe(true);
      expect(result.host).toBe("127.0.0.1");
    });
  });

  describe("assertIsolatedDatabase()", () => {
    it("throws UnsafeDatabaseError when a Neon connection string is passed", () => {
      const neonUrl = "postgresql://user:pass@ep-cool-fog-123456.us-east-2.aws.neon.tech/neondb";
      expect(() => assertIsolatedDatabase(neonUrl)).toThrow(UnsafeDatabaseError);
      expect(() => assertIsolatedDatabase(neonUrl)).toThrow(/DATABASE SAFETY VIOLATION/);
    });

    it("does not throw when an isolated localhost database connection string is passed", () => {
      const localUrl = "postgresql://test:test@localhost:5433/zyoris_test";
      expect(() => assertIsolatedDatabase(localUrl)).not.toThrow();
    });
  });
});
