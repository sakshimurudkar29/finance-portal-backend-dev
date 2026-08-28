// ────────────────────────────────────────────────────────────────────────────
// PaginationStrategy.ts — API-Agnostic Pagination Abstractions
// ────────────────────────────────────────────────────────────────────────────
//
// External APIs paginate differently. This module provides a strategy
// interface and three concrete implementations that cover ~95% of REST
// APIs in the wild:
//
//   1. Page-based:     ?page=1&per_page=100
//   2. Offset/Limit:   ?offset=0&limit=100
//   3. Cursor-based:   ?cursor=abc123&limit=100
//
// Design invariants:
//   • Pure functions — no I/O, no side effects, no state mutation
//   • Each strategy operates on ConnectorRequestConfig immutably
//   • Strategies are responsible for TWO things:
//       a) Injecting pagination params into the OUTGOING request
//       b) Parsing the INCOMING response to determine next-page state
//   • The "how to extract records from the response" is configurable
//     via `dataPath` — a dot-separated path into the JSON body
//     (e.g. "data.results", "items", "response.leads")
// ────────────────────────────────────────────────────────────────────────────

import { z } from "zod";
import type { ConnectorRequestConfig, ConnectorResponse } from "./IConnector";

// ────────────────────────────────────────────────────────────────────────────
// 1. Pagination State — Tracks Position Across Pages
// ────────────────────────────────────────────────────────────────────────────

/**
 * Opaque state object passed between pagination iterations.
 * Each strategy interprets the relevant fields and ignores the rest.
 */
export interface PaginationState {
  /** Current page number (1-indexed, used by PagePagination) */
  page?:       number;
  /** Current offset (0-indexed, used by OffsetPagination) */
  offset?:     number;
  /** Cursor token for the next page (used by CursorPagination) */
  cursor?:     string | null;
  /** Whether more pages exist */
  hasMore:     boolean;
  /** Running total of records fetched so far (safety counter) */
  totalFetched: number;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. Pagination Strategy Interface
// ────────────────────────────────────────────────────────────────────────────

/**
 * Contract for all pagination strategies.
 *
 * The GenericRestConnector calls these two methods in a loop:
 *   1. `applyToRequest()` — inject pagination params into the request
 *   2. `extractNextState()` — parse the response and decide if there's a next page
 *
 * Strategies are stateless — all state is carried in `PaginationState`.
 */
export interface IPaginationStrategy {
  /** Discriminant for logging and diagnostics */
  readonly type: string;

  /**
   * Return the initial pagination state before the first request.
   */
  initialState(): PaginationState;

  /**
   * Inject pagination parameters into the request config.
   * Returns a NEW config — never mutates the original.
   *
   * @param request - The base request config (already has auth applied)
   * @param state   - Current pagination position
   * @returns A new request config with pagination params injected
   */
  applyToRequest(
    request: ConnectorRequestConfig,
    state: PaginationState,
  ): ConnectorRequestConfig;

  /**
   * Parse the response and compute the next pagination state.
   *
   * @param response     - The raw connector response
   * @param currentState - The state used for the request that produced this response
   * @param records      - The extracted records array (already parsed via dataPath)
   * @returns The next pagination state (with hasMore = false when exhausted)
   */
  extractNextState(
    response: ConnectorResponse,
    currentState: PaginationState,
    records: unknown[],
  ): PaginationState;
}

// ────────────────────────────────────────────────────────────────────────────
// 3. Configuration Schemas (Zod-first)
// ────────────────────────────────────────────────────────────────────────────

export const PaginationType = {
  PAGE:   "page",
  OFFSET: "offset",
  CURSOR: "cursor",
  NONE:   "none",
} as const;

export type PaginationType = (typeof PaginationType)[keyof typeof PaginationType];

// --- Page-based config ---

export const PagePaginationConfigSchema = z.object({
  type:             z.literal(PaginationType.PAGE),
  /** Query param name for the page number (e.g. "page", "pageNo") */
  pageParam:        z.string().min(1).default("page"),
  /** Query param name for page size (e.g. "per_page", "pageSize", "limit") */
  pageSizeParam:    z.string().min(1).default("per_page"),
  /** Number of records per page */
  pageSize:         z.number().int().min(1).max(1000).default(100),
  /** Starting page number — most APIs start at 1, some at 0 */
  startPage:        z.number().int().min(0).default(1),
  /**
   * Optional: dot-path to the total count in the response body
   * (e.g. "meta.total", "pagination.totalRecords").
   * If provided, used to determine `hasMore`. If absent, falls back
   * to "fewer records than pageSize = last page".
   */
  totalCountPath:   z.string().optional(),
});

// --- Offset/Limit config ---

export const OffsetPaginationConfigSchema = z.object({
  type:             z.literal(PaginationType.OFFSET),
  /** Query param name for the offset (e.g. "offset", "skip", "start") */
  offsetParam:      z.string().min(1).default("offset"),
  /** Query param name for the limit (e.g. "limit", "count", "take") */
  limitParam:       z.string().min(1).default("limit"),
  /** Number of records per request */
  limit:            z.number().int().min(1).max(1000).default(100),
  /** Starting offset — almost always 0 */
  startOffset:      z.number().int().min(0).default(0),
  /**
   * Optional: dot-path to the total count in the response body.
   * Same semantics as PagePagination.totalCountPath.
   */
  totalCountPath:   z.string().optional(),
});

// --- Cursor-based config ---

export const CursorPaginationConfigSchema = z.object({
  type:             z.literal(PaginationType.CURSOR),
  /** Query param name for the cursor token (e.g. "cursor", "after", "next_token") */
  cursorParam:      z.string().min(1).default("cursor"),
  /** Query param name for page size (e.g. "limit", "count", "first") */
  limitParam:       z.string().min(1).default("limit"),
  /** Number of records per request */
  limit:            z.number().int().min(1).max(1000).default(100),
  /**
   * Dot-path to the next cursor value in the response body.
   * (e.g. "meta.next_cursor", "pagination.cursor", "nextPageToken")
   * A null/undefined/empty value at this path signals "no more pages".
   */
  nextCursorPath:   z.string().min(1),
  /**
   * Where to inject the cursor — most APIs use query params,
   * some use request body (e.g. Slack's Web API).
   */
  cursorPlacement:  z.enum(["query", "body"]).default("query"),
});

// --- No-pagination config ---

export const NoPaginationConfigSchema = z.object({
  type: z.literal(PaginationType.NONE),
});

/**
 * Discriminated union of all pagination configurations.
 */
export const PaginationConfigSchema = z.discriminatedUnion("type", [
  PagePaginationConfigSchema,
  OffsetPaginationConfigSchema,
  CursorPaginationConfigSchema,
  NoPaginationConfigSchema,
]);

export type PagePaginationConfig   = z.infer<typeof PagePaginationConfigSchema>;
export type OffsetPaginationConfig = z.infer<typeof OffsetPaginationConfigSchema>;
export type CursorPaginationConfig = z.infer<typeof CursorPaginationConfigSchema>;
export type NoPaginationConfig     = z.infer<typeof NoPaginationConfigSchema>;
export type PaginationConfig       = z.infer<typeof PaginationConfigSchema>;

// ────────────────────────────────────────────────────────────────────────────
// 4. Utility: Deep Property Access by Dot-Path
// ────────────────────────────────────────────────────────────────────────────

/**
 * Safely resolve a dot-separated path into a nested object.
 *
 * @example
 *   getByPath({ meta: { total: 42 } }, "meta.total") → 42
 *   getByPath({ data: [1,2,3] }, "data") → [1,2,3]
 *   getByPath({}, "a.b.c") → undefined
 */
export function getByPath(obj: unknown, path: string): unknown {
  if (obj === null || obj === undefined || path.length === 0) return undefined;

  const segments = path.split(".");
  let current: unknown = obj;

  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }

  return current;
}

// ────────────────────────────────────────────────────────────────────────────
// 5. Page-Based Pagination Strategy
// ────────────────────────────────────────────────────────────────────────────

/**
 * Standard page-number pagination.
 *
 * Request: GET /items?page=2&per_page=100
 *
 * Termination:
 *   • If `totalCountPath` is configured → fetched >= total
 *   • Otherwise → returned records < pageSize (last partial page)
 */
export class PagePaginationStrategy implements IPaginationStrategy {
  public readonly type = PaginationType.PAGE;

  constructor(private readonly config: PagePaginationConfig) {}

  initialState(): PaginationState {
    return {
      page:         this.config.startPage,
      hasMore:      true,
      totalFetched: 0,
    };
  }

  applyToRequest(
    request: ConnectorRequestConfig,
    state: PaginationState,
  ): ConnectorRequestConfig {
    return {
      ...request,
      params: {
        ...request.params,
        [this.config.pageParam]:     state.page ?? this.config.startPage,
        [this.config.pageSizeParam]: this.config.pageSize,
      },
    };
  }

  extractNextState(
    response: ConnectorResponse,
    currentState: PaginationState,
    records: unknown[],
  ): PaginationState {
    const newTotal = currentState.totalFetched + records.length;
    const nextPage = (currentState.page ?? this.config.startPage) + 1;

    // Primary: check totalCount from response if path is configured
    if (this.config.totalCountPath) {
      const total = getByPath(response.data, this.config.totalCountPath);
      if (typeof total === "number" && total > 0) {
        return {
          page:         nextPage,
          hasMore:      newTotal < total,
          totalFetched: newTotal,
        };
      }
    }

    // Fallback: fewer records than pageSize → last page
    return {
      page:         nextPage,
      hasMore:      records.length >= this.config.pageSize,
      totalFetched: newTotal,
    };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 6. Offset/Limit Pagination Strategy
// ────────────────────────────────────────────────────────────────────────────

/**
 * Offset-based pagination (skip/take pattern).
 *
 * Request: GET /items?offset=200&limit=100
 *
 * Termination: same heuristics as page-based.
 */
export class OffsetPaginationStrategy implements IPaginationStrategy {
  public readonly type = PaginationType.OFFSET;

  constructor(private readonly config: OffsetPaginationConfig) {}

  initialState(): PaginationState {
    return {
      offset:       this.config.startOffset,
      hasMore:      true,
      totalFetched: 0,
    };
  }

  applyToRequest(
    request: ConnectorRequestConfig,
    state: PaginationState,
  ): ConnectorRequestConfig {
    return {
      ...request,
      params: {
        ...request.params,
        [this.config.offsetParam]: state.offset ?? this.config.startOffset,
        [this.config.limitParam]:  this.config.limit,
      },
    };
  }

  extractNextState(
    response: ConnectorResponse,
    currentState: PaginationState,
    records: unknown[],
  ): PaginationState {
    const newTotal  = currentState.totalFetched + records.length;
    const nextOffset = (currentState.offset ?? this.config.startOffset) + records.length;

    // Primary: check totalCount from response if path is configured
    if (this.config.totalCountPath) {
      const total = getByPath(response.data, this.config.totalCountPath);
      if (typeof total === "number" && total > 0) {
        return {
          offset:       nextOffset,
          hasMore:      newTotal < total,
          totalFetched: newTotal,
        };
      }
    }

    // Fallback: fewer records than limit → last page
    return {
      offset:       nextOffset,
      hasMore:      records.length >= this.config.limit,
      totalFetched: newTotal,
    };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 7. Cursor-Based Pagination Strategy
// ────────────────────────────────────────────────────────────────────────────

/**
 * Cursor/token-based pagination (keyset pattern).
 *
 * Request: GET /items?cursor=eyJpZCI6MTIzfQ&limit=100
 *
 * Termination: `nextCursorPath` resolves to null/undefined/empty string.
 *
 * Supports cursor injection into either query params or request body,
 * controlled by `cursorPlacement`.
 */
export class CursorPaginationStrategy implements IPaginationStrategy {
  public readonly type = PaginationType.CURSOR;

  constructor(private readonly config: CursorPaginationConfig) {}

  initialState(): PaginationState {
    return {
      cursor:       null,  // null = first request, no cursor yet
      hasMore:      true,
      totalFetched: 0,
    };
  }

  applyToRequest(
    request: ConnectorRequestConfig,
    state: PaginationState,
  ): ConnectorRequestConfig {
    // For the first request, don't send a cursor param at all —
    // many APIs treat an explicit empty cursor as an error.
    if (state.cursor === null || state.cursor === undefined) {
      if (this.config.cursorPlacement === "body") {
        return {
          ...request,
          body: {
            ...(request.body as Record<string, unknown> | undefined),
            [this.config.limitParam]: this.config.limit,
          },
        };
      }

      return {
        ...request,
        params: {
          ...request.params,
          [this.config.limitParam]: this.config.limit,
        },
      };
    }

    // Subsequent requests — inject the cursor
    if (this.config.cursorPlacement === "body") {
      return {
        ...request,
        body: {
          ...(request.body as Record<string, unknown> | undefined),
          [this.config.cursorParam]: state.cursor,
          [this.config.limitParam]:  this.config.limit,
        },
      };
    }

    return {
      ...request,
      params: {
        ...request.params,
        [this.config.cursorParam]: state.cursor,
        [this.config.limitParam]:  this.config.limit,
      },
    };
  }

  extractNextState(
    response: ConnectorResponse,
    currentState: PaginationState,
    records: unknown[],
  ): PaginationState {
    const newTotal   = currentState.totalFetched + records.length;
    const nextCursor = getByPath(response.data, this.config.nextCursorPath);

    // A falsy cursor (null, undefined, "") means no more pages
    const cursorValue = typeof nextCursor === "string" && nextCursor.length > 0
      ? nextCursor
      : null;

    return {
      cursor:       cursorValue,
      hasMore:      cursorValue !== null && cursorValue !== undefined && records.length > 0,
      totalFetched: newTotal,
    };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 8. No-Pagination Strategy (Single Request)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Identity strategy for APIs that return everything in a single response.
 * The loop in GenericRestConnector will execute exactly one iteration.
 */
export class NoPaginationStrategy implements IPaginationStrategy {
  public readonly type = PaginationType.NONE;

  initialState(): PaginationState {
    return { hasMore: true, totalFetched: 0 };
  }

  applyToRequest(
    request: ConnectorRequestConfig,
  ): ConnectorRequestConfig {
    return request;
  }

  extractNextState(
    _response: ConnectorResponse,
    currentState: PaginationState,
    records: unknown[],
  ): PaginationState {
    return {
      hasMore:      false,
      totalFetched: currentState.totalFetched + records.length,
    };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 9. Factory — Compile-time Exhaustive Resolver
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the correct `IPaginationStrategy` for a given config.
 *
 * Same `never` exhaustiveness trick as AuthAdapters.resolveAuthAdapter —
 * adding a new PaginationType without a case here causes a compile error.
 */
export function resolvePaginationStrategy(
  config: PaginationConfig,
): IPaginationStrategy {
  switch (config.type) {
    case PaginationType.PAGE:
      return new PagePaginationStrategy(config);

    case PaginationType.OFFSET:
      return new OffsetPaginationStrategy(config);

    case PaginationType.CURSOR:
      return new CursorPaginationStrategy(config);

    case PaginationType.NONE:
      return new NoPaginationStrategy();

    default: {
      const _exhaustive: never = config;
      throw new Error(
        `Unhandled pagination type: ${(_exhaustive as PaginationConfig).type}`,
      );
    }
  }
}
