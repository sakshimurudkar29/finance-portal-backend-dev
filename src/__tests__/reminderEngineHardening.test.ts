import {
  isTransientError,
  calculateRetryDelayMs,
  computeStableDedupKey,
  computeReminderGroupKey,
} from "../services/reminderEngine.service";

describe("Phase 5: Reminder Worker Hardening — Retry, Dedup, Aggregation", () => {
  describe("1. Failure Classification (Transient vs Permanent)", () => {
    it("classifies network connection drops and timeouts as transient", () => {
      expect(isTransientError(new Error("connect ECONNRESET 127.0.0.1:587"))).toBe(true);
      expect(isTransientError(new Error("Connection ETIMEDOUT"))).toBe(true);
      expect(isTransientError(new Error("getaddrinfo ENOTFOUND smtp.provider.com"))).toBe(true);
      expect(isTransientError(new Error("Socket connection closed unexpectedly"))).toBe(true);
      expect(isTransientError(new Error("Request timed out after 5000ms"))).toBe(true);
    });

    it("classifies SMTP connection and server errors as transient", () => {
      expect(isTransientError(new Error("SMTP server greeting never received"))).toBe(true);
      expect(isTransientError(new Error("HTTP 502 Bad Gateway"))).toBe(true);
      expect(isTransientError(new Error("HTTP 503 Service Unavailable"))).toBe(true);
      expect(isTransientError(new Error("Rate limit exceeded 429"))).toBe(true);
    });

    it("classifies database connection pool and availability errors as transient", () => {
      expect(isTransientError(new Error("P1001: Can't reach database server at localhost:5432"))).toBe(true);
      expect(isTransientError(new Error("P1002: Database server reached but timed out"))).toBe(true);
      expect(isTransientError(new Error("P1008: Operations timed out"))).toBe(true);
      expect(isTransientError(new Error("P1017: Server has closed the connection"))).toBe(true);
    });

    it("classifies invalid recipient or missing user errors as permanent", () => {
      expect(isTransientError(new Error("User not found"))).toBe(false);
      expect(isTransientError(new Error("Invalid recipient ID specified"))).toBe(false);
      expect(isTransientError(new Error("Recipient address rejected"))).toBe(false);
    });

    it("classifies invalid email or permanent SMTP 550 codes as permanent", () => {
      expect(isTransientError(new Error("Invalid email address syntax"))).toBe(false);
      expect(isTransientError(new Error("550 Mailbox unavailable"))).toBe(false);
      expect(isTransientError(new Error("553 Mailbox name not allowed"))).toBe(false);
      expect(isTransientError(new Error("554 Transaction failed"))).toBe(false);
    });

    it("classifies contract validation faults as permanent", () => {
      expect(isTransientError(new Error("Validation Error: title is required"))).toBe(false);
      expect(isTransientError(new Error("ZodError: invalid type for aggregateType"))).toBe(false);
    });
  });

  describe("2. Exponential Backoff Formula", () => {
    it("calculates 2s, 4s, and 8s for attempts 1, 2, and 3", () => {
      expect(calculateRetryDelayMs(1)).toBe(2000); // 2^1 * 1000 = 2000ms
      expect(calculateRetryDelayMs(2)).toBe(4000); // 2^2 * 1000 = 4000ms
      expect(calculateRetryDelayMs(3)).toBe(8000); // 2^3 * 1000 = 8000ms
    });
  });

  describe("3. Stable Deduplication Strategy", () => {
    it("produces deterministic SHA256 hashes that do not fluctuate with time", () => {
      const orgId = "org_123";
      const userId = "usr_456";
      const reminderId = "rem_789";

      const hash1 = computeStableDedupKey(orgId, userId, reminderId);
      const hash2 = computeStableDedupKey(orgId, userId, reminderId);

      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    });

    it("produces different keys for different reminders or users", () => {
      const orgId = "org_123";
      const keyA = computeStableDedupKey(orgId, "user_1", "reminder_1");
      const keyB = computeStableDedupKey(orgId, "user_2", "reminder_1");
      const keyC = computeStableDedupKey(orgId, "user_1", "reminder_2");

      expect(keyA).not.toBe(keyB);
      expect(keyA).not.toBe(keyC);
    });
  });

  describe("4. Aggregation GroupKey Strategy", () => {
    it("formats groupKey based on organization, user, and date bucket", () => {
      const groupKey = computeReminderGroupKey("org_100", "usr_200", "2026-09-20");
      expect(groupKey).toBe("reminder:org_100:usr_200:2026-09-20");
    });
  });
});
