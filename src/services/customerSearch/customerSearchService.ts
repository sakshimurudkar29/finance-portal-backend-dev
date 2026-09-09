import { PrismaClient, Prisma } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import {
  normalizeEmail,
  normalizePhone,
  normalizeExternalIdentifier,
} from "../../utils/identityNormalization";
import {
  CustomerSearchParams,
  CustomerSearchResponse,
  CustomerSearchResultItem,
  MatchedFieldInfo,
  RelatedMatchSummary,
  SearchCursorPayload,
  SearchMatchType,
  SearchScopeType,
  VALID_SEARCH_SCOPE_TYPES,
} from "../../types/customerSearch";

export const SEARCH_SCORES: Record<SearchMatchType, number> = {
  EXACT_CUSTOMER_ID: 100,
  EXACT_EXTERNAL_ID: 95,
  EXACT_EMAIL: 90,
  EXACT_PHONE: 90,
  EXACT_NAME: 80,
  PREFIX_NAME: 65,
  TOKEN_NAME: 50,
  FUZZY_NAME: 35,
  RELATED_EXACT: 25,
  RELATED_PARTIAL: 15,
};

export const MAX_QUERY_LENGTH = 200;
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

/**
 * Calculates Levenshtein edit distance between two strings.
 */
export function calculateLevenshtein(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,      // deletion
        d[i][j - 1] + 1,      // insertion
        d[i - 1][j - 1] + cost // substitution
      );
    }
  }
  return d[m][n];
}

/**
 * Checks if a candidate text fuzzy-matches query token with typo tolerance.
 */
export function isFuzzyMatch(candidate: string, queryToken: string): boolean {
  const c = candidate.toLowerCase().trim();
  const q = queryToken.toLowerCase().trim();
  if (!c || !q) return false;
  if (c.includes(q)) return true;
  if (q.length >= 4) {
    const maxDistance = q.length >= 5 ? 2 : 1;
    const words = c.split(/[\s\-_.,]+/);
    for (const word of words) {
      if (Math.abs(word.length - q.length) <= maxDistance) {
        if (calculateLevenshtein(word, q) <= maxDistance) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Encodes cursor payload into URL-safe base64 string.
 */
export function encodeSearchCursor(payload: SearchCursorPayload): string {
  const json = JSON.stringify({ score: payload.score, id: payload.id });
  return Buffer.from(json, "utf8").toString("base64url");
}

/**
 * Decodes and validates base64 cursor string.
 */
export function decodeSearchCursor(cursorStr: string): SearchCursorPayload {
  try {
    const raw = Buffer.from(cursorStr, "base64url").toString("utf8");
    const parsed = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.score !== "number" ||
      typeof parsed.id !== "string"
    ) {
      throw new Error("Malformed cursor shape");
    }
    return { score: parsed.score, id: parsed.id };
  } catch {
    throw AppError.badRequest("Invalid pagination cursor provided.");
  }
}

export class CustomerSearchService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  /**
   * Universal customer search across canonical customers and related CRM/communication metadata.
   */
  async search(
    organizationId: string,
    params: CustomerSearchParams
  ): Promise<CustomerSearchResponse> {
    if (!organizationId) {
      throw AppError.forbidden("Organization context is required for search.");
    }

    const rawQ = params.q ?? "";
    const trimmedQ = rawQ.trim().replace(/\s+/g, " ");

    if (trimmedQ.length > MAX_QUERY_LENGTH) {
      throw AppError.badRequest(
        `Search query cannot exceed ${MAX_QUERY_LENGTH} characters.`
      );
    }

    const limit = Math.min(
      Math.max(params.limit ?? DEFAULT_PAGE_LIMIT, 1),
      MAX_PAGE_LIMIT
    );

    const activeScopes = this.resolveActiveScopes(params.types);

    // Empty query returns empty result set safely
    if (!trimmedQ) {
      return {
        results: [],
        pagination: {
          limit,
          hasMore: false,
          nextCursor: null,
          totalMatches: 0,
        },
        query: {
          q: rawQ,
          normalizedQuery: "",
          types: activeScopes,
        },
      };
    }

    const lowerQ = trimmedQ.toLowerCase();
    const normEmail = normalizeEmail(trimmedQ);
    const normPhone = normalizePhone(trimmedQ);
    const { system: normSystem, id: normExtId } = normalizeExternalIdentifier(null, trimmedQ);
    const queryTokens = lowerQ.split(" ").filter((t) => t.length > 0);

    // Deduplication map aggregating matches under canonical Customer ID (or standalone entity ID)
    const aggregatedResults = new Map<string, CustomerSearchResultItem>();

    // Concurrently gather matches across requested scopes strictly scoped to tenant
    await Promise.all([
      activeScopes.includes("customer")
        ? this.searchCustomers(organizationId, trimmedQ, lowerQ, normEmail, normPhone, normExtId, queryTokens, aggregatedResults)
        : Promise.resolve(),

      activeScopes.includes("company")
        ? this.searchCompanies(organizationId, trimmedQ, lowerQ, normExtId, queryTokens, aggregatedResults)
        : Promise.resolve(),

      activeScopes.includes("contact")
        ? this.searchContacts(organizationId, trimmedQ, lowerQ, normEmail, normPhone, normExtId, queryTokens, aggregatedResults)
        : Promise.resolve(),

      activeScopes.includes("deal")
        ? this.searchDeals(organizationId, trimmedQ, lowerQ, normExtId, queryTokens, aggregatedResults)
        : Promise.resolve(),

      activeScopes.includes("timeline")
        ? this.searchTimeline(organizationId, trimmedQ, lowerQ, aggregatedResults)
        : Promise.resolve(),

      activeScopes.includes("communication")
        ? this.searchCommunications(organizationId, trimmedQ, lowerQ, normEmail, normPhone, aggregatedResults)
        : Promise.resolve(),
    ]);

    // Deterministic ranking and multi-match boost
    const rankedList: CustomerSearchResultItem[] = Array.from(aggregatedResults.values()).map((item) => {
      let finalScore = item.score;
      // Deterministic multi-match boost: up to +4 points for matching multiple distinct fields,
      // strictly capped so non-exact matches never reach exact identifier tier (ceiling 84)
      if (item.matchedFields.length > 1) {
        const boost = Math.min(item.matchedFields.length - 1, 4);
        if (finalScore < SEARCH_SCORES.EXACT_NAME) {
          finalScore = Math.min(finalScore + boost, SEARCH_SCORES.EXACT_NAME - 1);
        } else if (finalScore < SEARCH_SCORES.EXACT_PHONE) {
          finalScore = Math.min(finalScore + boost, SEARCH_SCORES.EXACT_PHONE - 1);
        }
      }
      return { ...item, score: finalScore };
    });

    // Deterministic sorting: score DESC, id ASC
    rankedList.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.id.localeCompare(b.id);
    });

    const totalMatches = rankedList.length;

    // Apply cursor-based pagination
    let paginatedList = rankedList;
    if (params.cursor) {
      const decodedCursor = decodeSearchCursor(params.cursor);
      paginatedList = rankedList.filter((item) => {
        if (item.score < decodedCursor.score) return true;
        if (item.score === decodedCursor.score && item.id.localeCompare(decodedCursor.id) > 0) return true;
        return false;
      });
    }

    const hasMore = paginatedList.length > limit;
    const pageItems = paginatedList.slice(0, limit);

    const nextCursor =
      hasMore && pageItems.length > 0
        ? encodeSearchCursor({
            score: pageItems[pageItems.length - 1].score,
            id: pageItems[pageItems.length - 1].id,
          })
        : null;

    return {
      results: pageItems,
      pagination: {
        limit,
        hasMore,
        nextCursor,
        totalMatches,
      },
      query: {
        q: rawQ,
        normalizedQuery: trimmedQ,
        types: activeScopes,
      },
    };
  }

  /**
   * Resolves and validates requested scope types.
   */
  private resolveActiveScopes(typesParam?: string[] | string): SearchScopeType[] {
    if (!typesParam) {
      return [...VALID_SEARCH_SCOPE_TYPES];
    }

    const rawList = Array.isArray(typesParam)
      ? typesParam
      : typesParam.split(",").map((s) => s.trim().toLowerCase());

    const activeScopes: SearchScopeType[] = [];
    for (const t of rawList) {
      if (!t) continue;
      const lower = t.toLowerCase() as SearchScopeType;
      if (!VALID_SEARCH_SCOPE_TYPES.includes(lower)) {
        throw AppError.badRequest(
          `Invalid search type '${t}'. Supported types: ${VALID_SEARCH_SCOPE_TYPES.join(", ")}`
        );
      }
      if (!activeScopes.includes(lower)) {
        activeScopes.push(lower);
      }
    }

    return activeScopes.length > 0 ? activeScopes : [...VALID_SEARCH_SCOPE_TYPES];
  }

  /**
   * Helper to aggregate matches under canonical customer or standalone entity.
   */
  private recordMatch(
    aggregatedResults: Map<string, CustomerSearchResultItem>,
    candidateKey: string,
    customerData: {
      id: string;
      customerId: string | null;
      entityType: "CUSTOMER" | "COMPANY" | "CONTACT" | "DEAL" | "TIMELINE" | "COMMUNICATION";
      displayName: string;
      summary: {
        email?: string | null;
        phone?: string | null;
        companyName?: string | null;
        lifecycleState?: string | null;
        canonicalType?: string | null;
        externalId?: string | null;
        externalSystem?: string | null;
      };
    },
    matchedField: MatchedFieldInfo,
    reason: string,
    relatedMatch?: RelatedMatchSummary
  ) {
    let existing = aggregatedResults.get(candidateKey);
    if (!existing) {
      existing = {
        id: customerData.id,
        customerId: customerData.customerId,
        entityType: customerData.entityType,
        displayName: customerData.displayName,
        summary: { ...customerData.summary },
        score: matchedField.score,
        matchedFields: [matchedField],
        matchedReasons: [reason],
        relatedMatches: relatedMatch ? [relatedMatch] : [],
      };
      aggregatedResults.set(candidateKey, existing);
    } else {
      if (matchedField.score > existing.score) {
        existing.score = matchedField.score;
      }
      const alreadyHasField = existing.matchedFields.some(
        (m) => m.field === matchedField.field && m.matchType === matchedField.matchType && m.entityId === matchedField.entityId
      );
      if (!alreadyHasField) {
        existing.matchedFields.push(matchedField);
      }
      if (!existing.matchedReasons.includes(reason)) {
        existing.matchedReasons.push(reason);
      }
      if (relatedMatch) {
        const alreadyHasRelated = existing.relatedMatches.some(
          (r) => r.entityType === relatedMatch.entityType && r.entityId === relatedMatch.entityId
        );
        if (!alreadyHasRelated) {
          existing.relatedMatches.push(relatedMatch);
        }
      }
    }
  }

  // ==========================================
  // Scope 1: Customer / Identity Search
  // ==========================================
  private async searchCustomers(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    normEmail: string | null,
    normPhone: string | null,
    normExtId: string | null,
    tokens: string[],
    results: Map<string, CustomerSearchResultItem>
  ) {
    const orConditions: Prisma.CustomerWhereInput[] = [
      { id: trimmedQ },
      { name: { contains: trimmedQ, mode: "insensitive" } },
      { email: { contains: trimmedQ, mode: "insensitive" } },
      { phone: { contains: trimmedQ, mode: "insensitive" } },
      { externalId: { contains: trimmedQ, mode: "insensitive" } },
    ];

    if (normEmail) {
      orConditions.push({ normalizedEmail: normEmail });
    }
    if (normPhone) {
      orConditions.push({ normalizedPhone: normPhone });
    }
    if (normExtId) {
      orConditions.push({ externalId: normExtId });
    }

    const customers = await this.db.customer.findMany({
      where: {
        organizationId,
        isMerged: false,
        OR: orConditions,
      },
      include: {
        company: { select: { id: true, name: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        owner: { select: { id: true, name: true, email: true } },
      },
      take: 100,
    });

    for (const c of customers) {
      const candidateKey = c.id;
      const baseSummary = {
        email: c.email,
        phone: c.phone,
        companyName: c.company?.name ?? null,
        lifecycleState: c.lifecycleState,
        canonicalType: c.canonicalType,
        externalId: c.externalId,
        externalSystem: c.externalSystem,
      };

      // 1. Exact Canonical Customer ID Match
      if (c.id === trimmedQ) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "id", matchType: "EXACT_CUSTOMER_ID", score: SEARCH_SCORES.EXACT_CUSTOMER_ID, value: c.id, entityType: "Customer", entityId: c.id },
          `Exact customer ID match: ${c.id}`
        );
      }

      // 2. Exact External Identifier Match
      if (c.externalId && (c.externalId === trimmedQ || (normExtId && c.externalId === normExtId))) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "externalId", matchType: "EXACT_EXTERNAL_ID", score: SEARCH_SCORES.EXACT_EXTERNAL_ID, value: c.externalId, entityType: "Customer", entityId: c.id },
          `Exact external ID match: ${c.externalId}`
        );
      }

      // 3. Exact Email Match
      if ((normEmail && c.normalizedEmail === normEmail) || (c.email && c.email.toLowerCase() === lowerQ)) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "email", matchType: "EXACT_EMAIL", score: SEARCH_SCORES.EXACT_EMAIL, value: c.email, entityType: "Customer", entityId: c.id },
          `Exact email match: ${c.email}`
        );
      }

      // 4. Exact Phone Match
      if ((normPhone && c.normalizedPhone === normPhone) || (c.phone && c.phone === trimmedQ)) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "phone", matchType: "EXACT_PHONE", score: SEARCH_SCORES.EXACT_PHONE, value: c.phone, entityType: "Customer", entityId: c.id },
          `Exact phone match: ${c.phone}`
        );
      }

      // 5. Name Matching (Exact > Prefix > Token > Fuzzy)
      const nameLower = c.name.toLowerCase();
      if (nameLower === lowerQ) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "name", matchType: "EXACT_NAME", score: SEARCH_SCORES.EXACT_NAME, value: c.name, entityType: "Customer", entityId: c.id },
          `Exact customer name match: ${c.name}`
        );
      } else if (nameLower.startsWith(lowerQ)) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "name", matchType: "PREFIX_NAME", score: SEARCH_SCORES.PREFIX_NAME, value: c.name, entityType: "Customer", entityId: c.id },
          `Customer name prefix match: ${c.name}`
        );
      } else if (tokens.some((tok) => nameLower.split(/\s+/).includes(tok))) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "name", matchType: "TOKEN_NAME", score: SEARCH_SCORES.TOKEN_NAME, value: c.name, entityType: "Customer", entityId: c.id },
          `Customer name word match: ${c.name}`
        );
      } else if (isFuzzyMatch(c.name, trimmedQ)) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "name", matchType: "FUZZY_NAME", score: SEARCH_SCORES.FUZZY_NAME, value: c.name, entityType: "Customer", entityId: c.id },
          `Customer name partial match: ${c.name}`
        );
      }

      // 6. Partial email/phone match
      if (c.email && c.email.toLowerCase().includes(lowerQ) && c.email.toLowerCase() !== lowerQ && (!normEmail || c.normalizedEmail !== normEmail)) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "email", matchType: "FUZZY_NAME", score: SEARCH_SCORES.FUZZY_NAME, value: c.email, entityType: "Customer", entityId: c.id },
          `Customer email partial match: ${c.email}`
        );
      }
      if (c.phone && c.phone.includes(trimmedQ) && c.phone !== trimmedQ && (!normPhone || c.normalizedPhone !== normPhone)) {
        this.recordMatch(
          results,
          candidateKey,
          { id: c.id, customerId: c.id, entityType: "CUSTOMER", displayName: c.name, summary: baseSummary },
          { field: "phone", matchType: "FUZZY_NAME", score: SEARCH_SCORES.FUZZY_NAME, value: c.phone, entityType: "Customer", entityId: c.id },
          `Customer phone partial match: ${c.phone}`
        );
      }
    }
  }

  // ==========================================
  // Scope 2: Company Search
  // ==========================================
  private async searchCompanies(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    normExtId: string | null,
    tokens: string[],
    results: Map<string, CustomerSearchResultItem>
  ) {
    const companies = await this.db.company.findMany({
      where: {
        organizationId,
        OR: [
          { id: trimmedQ },
          { externalId: trimmedQ },
          ...(normExtId ? [{ externalId: normExtId }] : []),
          { name: { contains: trimmedQ, mode: "insensitive" } },
          { legalName: { contains: trimmedQ, mode: "insensitive" } },
          { email: { contains: trimmedQ, mode: "insensitive" } },
          { website: { contains: trimmedQ, mode: "insensitive" } },
        ],
      },
      include: {
        customers: {
          where: { organizationId, isMerged: false },
          select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
        },
      },
      take: 50,
    });

    for (const comp of companies) {
      const compNameLower = comp.name.toLowerCase();
      let matchType: SearchMatchType = "FUZZY_NAME";
      let matchScore = SEARCH_SCORES.FUZZY_NAME;
      let reason = `Company partial match: ${comp.name}`;

      if (comp.id === trimmedQ || (comp.externalId && comp.externalId === trimmedQ)) {
        matchType = "EXACT_EXTERNAL_ID";
        matchScore = SEARCH_SCORES.EXACT_EXTERNAL_ID;
        reason = `Exact company identifier match: ${comp.externalId || comp.id}`;
      } else if (compNameLower === lowerQ) {
        matchType = "EXACT_NAME";
        matchScore = SEARCH_SCORES.EXACT_NAME;
        reason = `Exact company name match: ${comp.name}`;
      } else if (compNameLower.startsWith(lowerQ)) {
        matchType = "PREFIX_NAME";
        matchScore = SEARCH_SCORES.PREFIX_NAME;
        reason = `Company name prefix match: ${comp.name}`;
      } else if (tokens.some((tok) => compNameLower.split(/\s+/).includes(tok))) {
        matchType = "TOKEN_NAME";
        matchScore = SEARCH_SCORES.TOKEN_NAME;
        reason = `Company name word match: ${comp.name}`;
      }

      const relatedMatch: RelatedMatchSummary = {
        entityType: "COMPANY",
        entityId: comp.id,
        title: comp.name,
        detail: comp.website ?? comp.email,
        matchReason: reason,
        matchedFields: ["name"],
      };

      if (comp.customers && comp.customers.length > 0) {
        for (const cust of comp.customers) {
          this.recordMatch(
            results,
            cust.id,
            {
              id: cust.id,
              customerId: cust.id,
              entityType: "CUSTOMER",
              displayName: cust.name,
              summary: {
                email: cust.email,
                phone: cust.phone,
                companyName: comp.name,
                lifecycleState: cust.lifecycleState,
                canonicalType: cust.canonicalType,
                externalId: cust.externalId,
                externalSystem: cust.externalSystem,
              },
            },
            { field: "company.name", matchType, score: matchScore, value: comp.name, entityType: "Company", entityId: comp.id },
            reason,
            relatedMatch
          );
        }
      } else {
        // Standalone Company match without canonical customer
        const candidateKey = `comp_${comp.id}`;
        this.recordMatch(
          results,
          candidateKey,
          {
            id: comp.id,
            customerId: null,
            entityType: "COMPANY",
            displayName: comp.name,
            summary: {
              email: comp.email,
              phone: comp.phone,
              companyName: comp.name,
              externalId: comp.externalId,
            },
          },
          { field: "name", matchType, score: matchScore, value: comp.name, entityType: "Company", entityId: comp.id },
          reason,
          relatedMatch
        );
      }
    }
  }

  // ==========================================
  // Scope 3: Contact Search
  // ==========================================
  private async searchContacts(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    normEmail: string | null,
    normPhone: string | null,
    normExtId: string | null,
    tokens: string[],
    results: Map<string, CustomerSearchResultItem>
  ) {
    const contacts = await this.db.contact.findMany({
      where: {
        organizationId,
        OR: [
          { id: trimmedQ },
          { externalId: trimmedQ },
          ...(normExtId ? [{ externalId: normExtId }] : []),
          { name: { contains: trimmedQ, mode: "insensitive" } },
          { email: { contains: trimmedQ, mode: "insensitive" } },
          { phone: { contains: trimmedQ, mode: "insensitive" } },
          { position: { contains: trimmedQ, mode: "insensitive" } },
        ],
      },
      include: {
        company: { select: { id: true, name: true } },
        customers: {
          where: { organizationId, isMerged: false },
          select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
        },
      },
      take: 50,
    });

    for (const cont of contacts) {
      const contNameLower = cont.name.toLowerCase();
      let matchType: SearchMatchType = "FUZZY_NAME";
      let matchScore = SEARCH_SCORES.FUZZY_NAME;
      let matchedField = "name";
      let reason = `Contact partial match: ${cont.name}`;

      if (cont.id === trimmedQ || (cont.externalId && cont.externalId === trimmedQ)) {
        matchType = "EXACT_EXTERNAL_ID";
        matchScore = SEARCH_SCORES.EXACT_EXTERNAL_ID;
        matchedField = "externalId";
        reason = `Exact contact identifier match: ${cont.externalId || cont.id}`;
      } else if (normEmail && cont.email && normalizeEmail(cont.email) === normEmail) {
        matchType = "EXACT_EMAIL";
        matchScore = SEARCH_SCORES.EXACT_EMAIL;
        matchedField = "email";
        reason = `Exact contact email match: ${cont.email}`;
      } else if (normPhone && cont.phone && normalizePhone(cont.phone) === normPhone) {
        matchType = "EXACT_PHONE";
        matchScore = SEARCH_SCORES.EXACT_PHONE;
        matchedField = "phone";
        reason = `Exact contact phone match: ${cont.phone}`;
      } else if (contNameLower === lowerQ) {
        matchType = "EXACT_NAME";
        matchScore = SEARCH_SCORES.EXACT_NAME;
        matchedField = "name";
        reason = `Exact contact name match: ${cont.name}`;
      } else if (contNameLower.startsWith(lowerQ)) {
        matchType = "PREFIX_NAME";
        matchScore = SEARCH_SCORES.PREFIX_NAME;
        matchedField = "name";
        reason = `Contact name prefix match: ${cont.name}`;
      } else if (tokens.some((tok) => contNameLower.split(/\s+/).includes(tok))) {
        matchType = "TOKEN_NAME";
        matchScore = SEARCH_SCORES.TOKEN_NAME;
        matchedField = "name";
        reason = `Contact name word match: ${cont.name}`;
      }

      const relatedMatch: RelatedMatchSummary = {
        entityType: "CONTACT",
        entityId: cont.id,
        title: cont.name,
        detail: cont.position ? `${cont.position} at ${cont.company?.name ?? "Company"}` : cont.email,
        matchReason: reason,
        matchedFields: [matchedField],
      };

      if (cont.customers && cont.customers.length > 0) {
        for (const cust of cont.customers) {
          this.recordMatch(
            results,
            cust.id,
            {
              id: cust.id,
              customerId: cust.id,
              entityType: "CUSTOMER",
              displayName: cust.name,
              summary: {
                email: cust.email ?? cont.email,
                phone: cust.phone ?? cont.phone,
                companyName: cont.company?.name ?? null,
                lifecycleState: cust.lifecycleState,
                canonicalType: cust.canonicalType,
                externalId: cust.externalId,
                externalSystem: cust.externalSystem,
              },
            },
            { field: `contact.${matchedField}`, matchType, score: matchScore, value: (cont as any)[matchedField], entityType: "Contact", entityId: cont.id },
            reason,
            relatedMatch
          );
        }
      } else {
        // Standalone Contact match
        const candidateKey = `cont_${cont.id}`;
        this.recordMatch(
          results,
          candidateKey,
          {
            id: cont.id,
            customerId: null,
            entityType: "CONTACT",
            displayName: cont.name,
            summary: {
              email: cont.email,
              phone: cont.phone,
              companyName: cont.company?.name ?? null,
              externalId: cont.externalId,
            },
          },
          { field: matchedField, matchType, score: matchScore, value: (cont as any)[matchedField], entityType: "Contact", entityId: cont.id },
          reason,
          relatedMatch
        );
      }
    }
  }

  // ==========================================
  // Scope 4: Deal Search
  // ==========================================
  private async searchDeals(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    normExtId: string | null,
    tokens: string[],
    results: Map<string, CustomerSearchResultItem>
  ) {
    const deals = await this.db.deal.findMany({
      where: {
        organizationId,
        OR: [
          { id: trimmedQ },
          { externalId: trimmedQ },
          ...(normExtId ? [{ externalId: normExtId }] : []),
          { name: { contains: trimmedQ, mode: "insensitive" } },
        ],
      },
      include: {
        customer: {
          select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
        },
        company: {
          select: {
            id: true,
            name: true,
            customers: {
              where: { organizationId, isMerged: false },
              select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
            },
          },
        },
        contact: {
          select: {
            id: true,
            name: true,
            customers: {
              where: { organizationId, isMerged: false },
              select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
            },
          },
        },
      },
      take: 50,
    });

    for (const deal of deals) {
      const dealNameLower = deal.name.toLowerCase();
      let matchType: SearchMatchType = "RELATED_PARTIAL";
      let matchScore = SEARCH_SCORES.RELATED_PARTIAL;
      let reason = `Related deal partial match: ${deal.name}`;

      if (deal.id === trimmedQ || (deal.externalId && deal.externalId === trimmedQ)) {
        matchType = "RELATED_EXACT";
        matchScore = SEARCH_SCORES.RELATED_EXACT;
        reason = `Exact deal identifier match: ${deal.externalId || deal.id}`;
      } else if (dealNameLower === lowerQ || dealNameLower.startsWith(lowerQ)) {
        matchType = "RELATED_EXACT";
        matchScore = SEARCH_SCORES.RELATED_EXACT;
        reason = `Related deal name match: ${deal.name}`;
      }

      const relatedMatch: RelatedMatchSummary = {
        entityType: "DEAL",
        entityId: deal.id,
        title: deal.name,
        detail: `${deal.stage} - ${deal.currency} ${deal.amount}`,
        matchReason: reason,
        matchedFields: ["name"],
      };

      // Traverse to find canonical customer
      const targetCustomerId =
        deal.customer?.id ??
        deal.customerId ??
        deal.company?.customers?.[0]?.id ??
        deal.contact?.customers?.[0]?.id;

      if (targetCustomerId) {
        const existingCust = results.get(targetCustomerId);
        const displayName = deal.customer?.name ?? existingCust?.displayName ?? deal.name;
        this.recordMatch(
          results,
          targetCustomerId,
          {
            id: targetCustomerId,
            customerId: targetCustomerId,
            entityType: "CUSTOMER",
            displayName,
            summary: {
              email: deal.customer?.email ?? existingCust?.summary.email,
              phone: deal.customer?.phone ?? existingCust?.summary.phone,
              companyName: deal.company?.name ?? existingCust?.summary.companyName ?? null,
              lifecycleState: deal.customer?.lifecycleState ?? existingCust?.summary.lifecycleState,
              canonicalType: deal.customer?.canonicalType ?? existingCust?.summary.canonicalType,
              externalId: deal.customer?.externalId ?? existingCust?.summary.externalId,
              externalSystem: deal.customer?.externalSystem ?? existingCust?.summary.externalSystem,
            },
          },
          { field: "deal.name", matchType, score: matchScore, value: deal.name, entityType: "Deal", entityId: deal.id },
          reason,
          relatedMatch
        );
      } else {
        // Standalone Deal match
        const candidateKey = `deal_${deal.id}`;
        this.recordMatch(
          results,
          candidateKey,
          {
            id: deal.id,
            customerId: null,
            entityType: "DEAL",
            displayName: deal.name,
            summary: {
              companyName: deal.company?.name ?? null,
              externalId: deal.externalId,
            },
          },
          { field: "name", matchType, score: matchScore, value: deal.name, entityType: "Deal", entityId: deal.id },
          reason,
          relatedMatch
        );
      }
    }
  }

  // ==========================================
  // Scope 5: Timeline / Activity Search
  // ==========================================
  private async searchTimeline(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    results: Map<string, CustomerSearchResultItem>
  ) {
    if (!(this.db as any).customerTimelineEvent?.findMany) return;

    const events = await this.db.customerTimelineEvent.findMany({
      where: {
        organizationId,
        OR: [
          { sourceEventId: trimmedQ },
          { externalId: trimmedQ },
          { eventType: { contains: trimmedQ, mode: "insensitive" } },
          { channel: { contains: trimmedQ, mode: "insensitive" } },
          { actorName: { contains: trimmedQ, mode: "insensitive" } },
        ],
      },
      take: 50,
      orderBy: { timestamp: "desc" },
    });

    // Also look up matching customer ids for these events
    const customerIds = Array.from(new Set(events.map((e) => e.customerId))).filter(Boolean);
    if (customerIds.length === 0) return;

    const customers = await this.db.customer.findMany({
      where: {
        organizationId,
        isMerged: false,
        id: { in: customerIds },
      },
      include: {
        company: { select: { id: true, name: true } },
      },
    });

    const customerMap = new Map(customers.map((c) => [c.id, c]));

    for (const evt of events) {
      const cust = customerMap.get(evt.customerId);
      if (!cust) continue;

      const isExact = evt.sourceEventId === trimmedQ || evt.externalId === trimmedQ;
      const matchType: SearchMatchType = isExact ? "RELATED_EXACT" : "RELATED_PARTIAL";
      const matchScore = isExact ? SEARCH_SCORES.RELATED_EXACT : SEARCH_SCORES.RELATED_PARTIAL;
      const reason = `Matched customer timeline activity: ${evt.eventType} via ${evt.channel ?? evt.source}`;

      const relatedMatch: RelatedMatchSummary = {
        entityType: "TIMELINE",
        entityId: evt.id,
        title: `${evt.eventType} (${evt.channel ?? evt.source})`,
        detail: evt.actorName ? `Actor: ${evt.actorName}` : null,
        matchReason: reason,
        matchedFields: ["eventType"],
      };

      this.recordMatch(
        results,
        cust.id,
        {
          id: cust.id,
          customerId: cust.id,
          entityType: "CUSTOMER",
          displayName: cust.name,
          summary: {
            email: cust.email,
            phone: cust.phone,
            companyName: cust.company?.name ?? null,
            lifecycleState: cust.lifecycleState,
            canonicalType: cust.canonicalType,
            externalId: cust.externalId,
            externalSystem: cust.externalSystem,
          },
        },
        { field: "timeline.eventType", matchType, score: matchScore, value: evt.eventType, entityType: "CustomerTimelineEvent", entityId: evt.id },
        reason,
        relatedMatch
      );
    }
  }

  // ==========================================
  // Scope 6: Communication Metadata Search
  // ==========================================
  private async searchCommunications(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    normEmail: string | null,
    normPhone: string | null,
    results: Map<string, CustomerSearchResultItem>
  ) {
    await Promise.all([
      // 1. Email subject / to search
      this.searchEmailCommunication(organizationId, trimmedQ, lowerQ, results),

      // 2. WhatsApp Conversation search
      this.searchWhatsAppCommunication(organizationId, trimmedQ, normPhone, results),

      // 3. Meeting title / location search
      this.searchMeetingCommunication(organizationId, trimmedQ, lowerQ, results),

      // 4. Call outcome / notes search
      this.searchCallCommunication(organizationId, trimmedQ, results),
    ]);
  }

  private async searchEmailCommunication(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    results: Map<string, CustomerSearchResultItem>
  ) {
    if (!(this.db as any).email?.findMany) return;

    const emails = await this.db.email.findMany({
      where: {
        organizationId,
        OR: [
          { subject: { contains: trimmedQ, mode: "insensitive" } },
          { to: { contains: trimmedQ, mode: "insensitive" } },
        ],
      },
      include: {
        contact: {
          select: {
            id: true,
            name: true,
            customers: {
              where: { organizationId, isMerged: false },
              select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
            },
          },
        },
      },
      take: 25,
      orderBy: { createdAt: "desc" },
    });

    for (const em of emails) {
      const cust = em.contact?.customers?.[0];
      if (!cust) continue;

      const reason = `Matched email communication: "${em.subject}"`;
      const relatedMatch: RelatedMatchSummary = {
        entityType: "COMMUNICATION",
        entityId: em.id,
        title: `Email: ${em.subject}`,
        detail: `To: ${em.to} (${em.direction})`,
        matchReason: reason,
        matchedFields: ["subject"],
      };

      this.recordMatch(
        results,
        cust.id,
        {
          id: cust.id,
          customerId: cust.id,
          entityType: "CUSTOMER",
          displayName: cust.name,
          summary: {
            email: cust.email,
            phone: cust.phone,
            lifecycleState: cust.lifecycleState,
            canonicalType: cust.canonicalType,
            externalId: cust.externalId,
            externalSystem: cust.externalSystem,
          },
        },
        { field: "email.subject", matchType: "RELATED_PARTIAL", score: SEARCH_SCORES.RELATED_PARTIAL, value: em.subject, entityType: "Email", entityId: em.id },
        reason,
        relatedMatch
      );
    }
  }

  private async searchWhatsAppCommunication(
    organizationId: string,
    trimmedQ: string,
    normPhone: string | null,
    results: Map<string, CustomerSearchResultItem>
  ) {
    const waDelegate = (this.db as any).whatsAppConversation ?? (this.db as any).whatsappConversation;
    if (!waDelegate?.findMany) return;

    const convos = await waDelegate.findMany({
      where: {
        organizationId,
        OR: [
          { customerName: { contains: trimmedQ, mode: "insensitive" } },
          { phoneNumber: { contains: trimmedQ, mode: "insensitive" } },
          ...(normPhone ? [{ phoneNumber: normPhone }] : []),
        ],
      },
      include: {
        contact: {
          select: {
            id: true,
            name: true,
            customers: {
              where: { organizationId, isMerged: false },
              select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
            },
          },
        },
      },
      take: 25,
    });

    for (const wa of convos) {
      const cust = wa.contact?.customers?.[0];
      if (!cust) continue;

      const isExactPhone = normPhone && wa.phoneNumber === normPhone;
      const matchType: SearchMatchType = isExactPhone ? "RELATED_EXACT" : "RELATED_PARTIAL";
      const matchScore = isExactPhone ? SEARCH_SCORES.RELATED_EXACT : SEARCH_SCORES.RELATED_PARTIAL;
      const reason = `Matched WhatsApp conversation: ${wa.customerName ?? wa.phoneNumber}`;

      const relatedMatch: RelatedMatchSummary = {
        entityType: "COMMUNICATION",
        entityId: wa.id,
        title: `WhatsApp: ${wa.customerName ?? wa.phoneNumber}`,
        detail: `Phone: ${wa.phoneNumber}`,
        matchReason: reason,
        matchedFields: ["customerName", "phoneNumber"],
      };

      this.recordMatch(
        results,
        cust.id,
        {
          id: cust.id,
          customerId: cust.id,
          entityType: "CUSTOMER",
          displayName: cust.name,
          summary: {
            email: cust.email,
            phone: cust.phone,
            lifecycleState: cust.lifecycleState,
            canonicalType: cust.canonicalType,
            externalId: cust.externalId,
            externalSystem: cust.externalSystem,
          },
        },
        { field: "whatsapp.customerName", matchType, score: matchScore, value: wa.customerName, entityType: "WhatsAppConversation", entityId: wa.id },
        reason,
        relatedMatch
      );
    }
  }

  private async searchMeetingCommunication(
    organizationId: string,
    trimmedQ: string,
    lowerQ: string,
    results: Map<string, CustomerSearchResultItem>
  ) {
    if (!(this.db as any).meeting?.findMany) return;

    const meetings = await this.db.meeting.findMany({
      where: {
        organizationId,
        OR: [
          { title: { contains: trimmedQ, mode: "insensitive" } },
          { location: { contains: trimmedQ, mode: "insensitive" } },
        ],
      },
      include: {
        contact: {
          select: {
            id: true,
            name: true,
            customers: {
              where: { organizationId, isMerged: false },
              select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
            },
          },
        },
      },
      take: 25,
      orderBy: { startTime: "desc" },
    });

    for (const mtg of meetings) {
      const cust = mtg.contact?.customers?.[0];
      if (!cust) continue;

      const isExact = mtg.title.toLowerCase() === lowerQ;
      const matchType: SearchMatchType = isExact ? "RELATED_EXACT" : "RELATED_PARTIAL";
      const matchScore = isExact ? SEARCH_SCORES.RELATED_EXACT : SEARCH_SCORES.RELATED_PARTIAL;
      const reason = `Matched meeting: "${mtg.title}"`;

      const relatedMatch: RelatedMatchSummary = {
        entityType: "COMMUNICATION",
        entityId: mtg.id,
        title: `Meeting: ${mtg.title}`,
        detail: mtg.location ? `Location: ${mtg.location}` : null,
        matchReason: reason,
        matchedFields: ["title"],
      };

      this.recordMatch(
        results,
        cust.id,
        {
          id: cust.id,
          customerId: cust.id,
          entityType: "CUSTOMER",
          displayName: cust.name,
          summary: {
            email: cust.email,
            phone: cust.phone,
            lifecycleState: cust.lifecycleState,
            canonicalType: cust.canonicalType,
            externalId: cust.externalId,
            externalSystem: cust.externalSystem,
          },
        },
        { field: "meeting.title", matchType, score: matchScore, value: mtg.title, entityType: "Meeting", entityId: mtg.id },
        reason,
        relatedMatch
      );
    }
  }

  private async searchCallCommunication(
    organizationId: string,
    trimmedQ: string,
    results: Map<string, CustomerSearchResultItem>
  ) {
    if (!(this.db as any).call?.findMany) return;

    const calls = await this.db.call.findMany({
      where: {
        organizationId,
        notes: { contains: trimmedQ, mode: "insensitive" },
      },
      include: {
        contact: {
          select: {
            id: true,
            name: true,
            customers: {
              where: { organizationId, isMerged: false },
              select: { id: true, name: true, email: true, phone: true, canonicalType: true, lifecycleState: true, externalId: true, externalSystem: true },
            },
          },
        },
      },
      take: 25,
      orderBy: { createdAt: "desc" },
    });

    for (const call of calls) {
      const cust = call.contact?.customers?.[0];
      if (!cust) continue;

      const reason = `Matched call note: "${call.notes?.slice(0, 40)}..."`;
      const relatedMatch: RelatedMatchSummary = {
        entityType: "COMMUNICATION",
        entityId: call.id,
        title: `Call (${call.outcome})`,
        detail: call.notes,
        matchReason: reason,
        matchedFields: ["notes"],
      };

      this.recordMatch(
        results,
        cust.id,
        {
          id: cust.id,
          customerId: cust.id,
          entityType: "CUSTOMER",
          displayName: cust.name,
          summary: {
            email: cust.email,
            phone: cust.phone,
            lifecycleState: cust.lifecycleState,
            canonicalType: cust.canonicalType,
            externalId: cust.externalId,
            externalSystem: cust.externalSystem,
          },
        },
        { field: "call.notes", matchType: "RELATED_PARTIAL", score: SEARCH_SCORES.RELATED_PARTIAL, value: call.notes, entityType: "Call", entityId: call.id },
        reason,
        relatedMatch
      );
    }
  }
}

export const customerSearchService = new CustomerSearchService();
