import {
  CustomerSearchService,
  calculateLevenshtein,
  isFuzzyMatch,
  encodeSearchCursor,
  decodeSearchCursor,
  SEARCH_SCORES,
} from "../src/services/customerSearch/customerSearchService";
import { AppError } from "../src/shared/error";

describe("Customer Search Engine Unit Tests", () => {
  const orgId = "org_search_engine_test";

  // Mock Prisma client with in-memory responses
  const createMockDb = (overrides: Partial<any> = {}) => {
    return {
      customer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      company: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      contact: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      deal: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      customerTimelineEvent: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      email: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      whatsappConversation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      meeting: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      call: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      ...overrides,
    } as any;
  };

  describe("String Utilities & Typo Tolerance", () => {
    it("should calculate Levenshtein distance accurately", () => {
      expect(calculateLevenshtein("kitten", "sitting")).toBe(3);
      expect(calculateLevenshtein("acme", "acme")).toBe(0);
      expect(calculateLevenshtein("acme", "acmee")).toBe(1);
      expect(calculateLevenshtein("", "test")).toBe(4);
    });

    it("should correctly identify fuzzy typo matches", () => {
      expect(isFuzzyMatch("Acme Corporation", "acme")).toBe(true);
      expect(isFuzzyMatch("Acmee Corporation", "acme")).toBe(true); // 1 typo
      expect(isFuzzyMatch("Wayne Enterprises", "wyane")).toBe(true); // transposition / 2 edit distance
      expect(isFuzzyMatch("Global Logistics", "completely_different")).toBe(false);
    });
  });

  describe("Cursor Encoding & Decoding", () => {
    it("should round-trip cursor payload safely", () => {
      const payload = { score: 90, id: "cust_12345" };
      const cursor = encodeSearchCursor(payload);
      expect(typeof cursor).toBe("string");

      const decoded = decodeSearchCursor(cursor);
      expect(decoded.score).toBe(90);
      expect(decoded.id).toBe("cust_12345");
    });

    it("should throw 400 validation error on corrupted cursor", () => {
      expect(() => decodeSearchCursor("invalid_base64_json!@#$")).toThrow(AppError);
      expect(() => decodeSearchCursor(Buffer.from("{\"score\": \"invalid\"}").toString("base64url"))).toThrow(AppError);
    });
  });

  describe("Query Normalization & Validation", () => {
    it("should return empty results cleanly for blank or whitespace query", async () => {
      const db = createMockDb();
      const service = new CustomerSearchService(db);

      const res = await service.search(orgId, { q: "   " });
      expect(res.results).toEqual([]);
      expect(res.pagination.totalMatches).toBe(0);
      expect(res.pagination.hasMore).toBe(false);
      expect(res.pagination.nextCursor).toBeNull();
      expect(db.customer.findMany).not.toHaveBeenCalled();
    });

    it("should reject query exceeding maximum length of 200 characters", async () => {
      const db = createMockDb();
      const service = new CustomerSearchService(db);
      const longQ = "a".repeat(201);

      await expect(service.search(orgId, { q: longQ })).rejects.toThrow(AppError);
    });

    it("should reject invalid search types with 400 validation error", async () => {
      const db = createMockDb();
      const service = new CustomerSearchService(db);

      await expect(
        service.search(orgId, { q: "acme", types: ["customer", "invalid_type"] })
      ).rejects.toThrow(AppError);
    });
  });

  describe("Exact Match Ranking Precedence", () => {
    it("should rank exact canonical Customer ID with score 100", async () => {
      const mockCustomer = {
        id: "cust_exact_id_1",
        name: "Acme Corp",
        email: "info@acme.com",
        normalizedEmail: "info@acme.com",
        phone: "+15551234567",
        normalizedPhone: "+15551234567",
        externalId: "ext_1",
        lifecycleState: "ACTIVE",
        canonicalType: "ORGANIZATION",
      };

      const db = createMockDb({
        customer: {
          findMany: jest.fn().mockResolvedValue([mockCustomer]),
        },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "cust_exact_id_1" });

      expect(res.results).toHaveLength(1);
      expect(res.results[0].score).toBe(SEARCH_SCORES.EXACT_CUSTOMER_ID);
      expect(res.results[0].matchedFields[0].matchType).toBe("EXACT_CUSTOMER_ID");
    });

    it("should rank exact external identifier with score 95", async () => {
      const mockCustomer = {
        id: "cust_ext_1",
        name: "Acme Corp",
        externalId: "EXT-ZYORIS-999",
        lifecycleState: "ACTIVE",
        canonicalType: "ORGANIZATION",
      };

      const db = createMockDb({
        customer: {
          findMany: jest.fn().mockResolvedValue([mockCustomer]),
        },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "EXT-ZYORIS-999" });

      expect(res.results).toHaveLength(1);
      expect(res.results[0].score).toBe(SEARCH_SCORES.EXACT_EXTERNAL_ID);
      expect(res.results[0].matchedFields.some((f) => f.matchType === "EXACT_EXTERNAL_ID")).toBe(true);
    });

    it("should rank exact normalized email with score 90", async () => {
      const mockCustomer = {
        id: "cust_email_1",
        name: "John Doe",
        email: "John.Doe@Example.com",
        normalizedEmail: "john.doe@example.com",
        lifecycleState: "ACTIVE",
        canonicalType: "INDIVIDUAL",
      };

      const db = createMockDb({
        customer: {
          findMany: jest.fn().mockResolvedValue([mockCustomer]),
        },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "john.doe@example.com" });

      expect(res.results).toHaveLength(1);
      expect(res.results[0].score).toBe(SEARCH_SCORES.EXACT_EMAIL);
      expect(res.results[0].matchedFields.some((f) => f.matchType === "EXACT_EMAIL")).toBe(true);
    });

    it("should rank exact normalized phone with score 90", async () => {
      const mockCustomer = {
        id: "cust_phone_1",
        name: "Jane Smith",
        phone: "+1 (555) 019-2834",
        normalizedPhone: "+15550192834",
        lifecycleState: "ACTIVE",
        canonicalType: "INDIVIDUAL",
      };

      const db = createMockDb({
        customer: {
          findMany: jest.fn().mockResolvedValue([mockCustomer]),
        },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "+15550192834" });

      expect(res.results).toHaveLength(1);
      expect(res.results[0].score).toBe(SEARCH_SCORES.EXACT_PHONE);
      expect(res.results[0].matchedFields.some((f) => f.matchType === "EXACT_PHONE")).toBe(true);
    });

    it("should prioritize exact identifier over fuzzy matches", async () => {
      const exactCustomer = {
        id: "cust_exact",
        name: "Alpha Beta",
        email: "exact@alpha.com",
        normalizedEmail: "exact@alpha.com",
      };
      const fuzzyCustomer = {
        id: "cust_fuzzy",
        name: "exact matching company name",
        email: "other@example.com",
      };

      const db = createMockDb({
        customer: {
          findMany: jest.fn().mockResolvedValue([exactCustomer, fuzzyCustomer]),
        },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "exact@alpha.com" });

      expect(res.results[0].id).toBe("cust_exact");
      expect(res.results[0].score).toBe(SEARCH_SCORES.EXACT_EMAIL);
    });
  });

  describe("Name Matching Tiers (Exact > Prefix > Token > Fuzzy)", () => {
    it("should assign EXACT_NAME (80) for exact name match", async () => {
      const customer = { id: "c1", name: "Stark Industries" };
      const db = createMockDb({ customer: { findMany: jest.fn().mockResolvedValue([customer]) } });
      const service = new CustomerSearchService(db);

      const res = await service.search(orgId, { q: "Stark Industries" });
      expect(res.results[0].score).toBe(SEARCH_SCORES.EXACT_NAME);
      expect(res.results[0].matchedFields[0].matchType).toBe("EXACT_NAME");
    });

    it("should assign PREFIX_NAME (65) for prefix name match", async () => {
      const customer = { id: "c1", name: "Stark Industries International" };
      const db = createMockDb({ customer: { findMany: jest.fn().mockResolvedValue([customer]) } });
      const service = new CustomerSearchService(db);

      const res = await service.search(orgId, { q: "Stark Industries" });
      expect(res.results[0].score).toBe(SEARCH_SCORES.PREFIX_NAME);
      expect(res.results[0].matchedFields[0].matchType).toBe("PREFIX_NAME");
    });

    it("should assign TOKEN_NAME (50) for word token match", async () => {
      const customer = { id: "c1", name: "Global Industries Stark" };
      const db = createMockDb({ customer: { findMany: jest.fn().mockResolvedValue([customer]) } });
      const service = new CustomerSearchService(db);

      const res = await service.search(orgId, { q: "Stark" });
      expect(res.results[0].score).toBe(SEARCH_SCORES.TOKEN_NAME);
      expect(res.results[0].matchedFields[0].matchType).toBe("TOKEN_NAME");
    });

    it("should assign FUZZY_NAME (35) for typo or partial substring match", async () => {
      const customer = { id: "c1", name: "Cyberdyne Systems" };
      const db = createMockDb({ customer: { findMany: jest.fn().mockResolvedValue([customer]) } });
      const service = new CustomerSearchService(db);

      const res = await service.search(orgId, { q: "Cyberdine" }); // 1 typo
      expect(res.results[0].score).toBe(SEARCH_SCORES.FUZZY_NAME);
      expect(res.results[0].matchedFields[0].matchType).toBe("FUZZY_NAME");
    });
  });

  describe("Deduplication & Canonical Customer Aggregation", () => {
    it("should aggregate matches across customer, deal, and timeline under single customer card", async () => {
      const customerId = "cust_agg_1";
      const customer = { id: customerId, name: "Omni Consumer Products", email: "contact@ocp.com" };
      const deal = { id: "deal_1", name: "OCP Security Upgrade", customerId, stage: "PROPOSAL", amount: 50000, currency: "USD" };
      const timelineEvent = { id: "tl_1", customerId, eventType: "MEETING_COMPLETED", channel: "MEETING", source: "CALENDAR" };

      const db = createMockDb({
        customer: { findMany: jest.fn().mockResolvedValue([customer]) },
        deal: { findMany: jest.fn().mockResolvedValue([deal]) },
        customerTimelineEvent: { findMany: jest.fn().mockResolvedValue([timelineEvent]) },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "OCP" });

      // Must be deduplicated to 1 result
      expect(res.results).toHaveLength(1);
      const result = res.results[0];
      expect(result.id).toBe(customerId);
      expect(result.customerId).toBe(customerId);
      expect(result.matchedFields.length).toBeGreaterThanOrEqual(2);
      expect(result.relatedMatches).toHaveLength(2); // Deal + Timeline
      expect(result.relatedMatches.some((r) => r.entityType === "DEAL")).toBe(true);
      expect(result.relatedMatches.some((r) => r.entityType === "TIMELINE")).toBe(true);
    });

    it("should return standalone entity when related record has no canonical customer linked", async () => {
      const unconvertedCompany = {
        id: "comp_standalone_1",
        name: "Acme Holdings Unlinked",
        customers: [],
      };

      const db = createMockDb({
        company: { findMany: jest.fn().mockResolvedValue([unconvertedCompany]) },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "Acme Holdings", types: ["company"] });

      expect(res.results).toHaveLength(1);
      expect(res.results[0].id).toBe("comp_standalone_1");
      expect(res.results[0].customerId).toBeNull();
      expect(res.results[0].entityType).toBe("COMPANY");
    });
  });

  describe("Related Entity Searches", () => {
    it("should search Communication metadata (Email subject, WhatsApp, Meeting, Call)", async () => {
      const customer = { id: "cust_comm_1", name: "LexCorp" };
      const email = {
        id: "em_1",
        subject: "Contract Renegotiation Discussion",
        to: "lex@lexcorp.com",
        direction: "OUTBOUND",
        contact: { customers: [customer] },
      };

      const db = createMockDb({
        email: { findMany: jest.fn().mockResolvedValue([email]) },
      });

      const service = new CustomerSearchService(db);
      const res = await service.search(orgId, { q: "Renegotiation", types: ["communication"] });

      expect(res.results).toHaveLength(1);
      expect(res.results[0].customerId).toBe("cust_comm_1");
      expect(res.results[0].matchedFields[0].field).toBe("email.subject");
      expect(res.results[0].relatedMatches[0].entityType).toBe("COMMUNICATION");
    });
  });

  describe("Cursor-Based Pagination", () => {
    it("should paginate stably with cursor and respect page limits", async () => {
      const customers = [
        { id: "cust_1", name: "AAA Inc", email: "a@test.com" },
        { id: "cust_2", name: "AAB Inc", email: "b@test.com" },
        { id: "cust_3", name: "AAC Inc", email: "c@test.com" },
      ];

      const db = createMockDb({
        customer: { findMany: jest.fn().mockResolvedValue(customers) },
      });

      const service = new CustomerSearchService(db);

      // Page 1: limit 2
      const page1 = await service.search(orgId, { q: "Inc", limit: 2 });
      expect(page1.results).toHaveLength(2);
      expect(page1.pagination.hasMore).toBe(true);
      expect(page1.pagination.nextCursor).not.toBeNull();

      // Page 2: with cursor
      const page2 = await service.search(orgId, { q: "Inc", limit: 2, cursor: page1.pagination.nextCursor! });
      expect(page2.results).toHaveLength(1);
      expect(page2.pagination.hasMore).toBe(false);
      expect(page2.pagination.nextCursor).toBeNull();

      // Ensure no duplicates between pages
      const page1Ids = page1.results.map((r) => r.id);
      const page2Ids = page2.results.map((r) => r.id);
      expect(page1Ids.some((id) => page2Ids.includes(id))).toBe(false);
    });
  });
});
