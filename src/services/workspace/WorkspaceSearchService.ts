import { prisma } from "../../lib/prisma";
import type { Prisma } from "@prisma/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface WorkspaceSearchParams {
  /** The search query string (case-insensitive partial match). */
  q: string;
  /** 1-based page number. Defaults to 1. */
  page: number;
  /** Results per entity group. Defaults to 20, max 50. */
  limit: number;
}

export interface WorkspaceSearchResultItem {
  id: string;
  type: "page" | "block" | "database";
  title: string;
  snippet: string | null;
  pageId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkspaceSearchResponse {
  query: string;
  page: number;
  limit: number;
  results: {
    pages: {
      items: WorkspaceSearchResultItem[];
      total: number;
    };
    blocks: {
      items: WorkspaceSearchResultItem[];
      total: number;
    };
    databases: {
      items: WorkspaceSearchResultItem[];
      total: number;
    };
  };
  totalResults: number;
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class WorkspaceSearchService {
  /**
   * Global search across Pages, Blocks, and Databases within a single
   * organization.
   *
   * **Security guarantees:**
   * - Every query includes an `organizationId` filter to enforce tenant
   *   isolation.
   * - Pages are further filtered by the user's `PagePermission` rows or
   *   by ownership (`createdById`). A user can only see a page if they
   *   created it OR have an explicit PagePermission entry.
   * - Blocks and databases inherit page-level permissions through a
   *   nested `page` filter.
   * - Archived pages (and their blocks / databases) are excluded.
   */
  async searchWorkspace(
    params: WorkspaceSearchParams,
    organizationId: string,
    userId: string,
  ): Promise<WorkspaceSearchResponse> {
    const { q, page, limit } = params;
    const offset = (page - 1) * limit;

    // Build the permission filter for pages — the user must either be the
    // creator or have an explicit PagePermission row.
    const pagePermissionFilter: Prisma.WorkspacePageWhereInput = {
      organizationId,
      isArchived: false,
      OR: [
        { createdById: userId },
        {
          permissions: {
            some: {
              userId,
              organizationId,
            },
          },
        },
      ],
    };

    // ------------------------------------------------------------------
    // 1. Search Pages (title ILIKE)
    // ------------------------------------------------------------------
    const pageWhere: Prisma.WorkspacePageWhereInput = {
      ...pagePermissionFilter,
      title: { contains: q, mode: "insensitive" },
    };

    const [pagesRaw, pagesTotal] = await Promise.all([
      prisma.workspacePage.findMany({
        where: pageWhere,
        select: {
          id: true,
          title: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: "desc" },
        skip: offset,
        take: limit,
      }),
      prisma.workspacePage.count({ where: pageWhere }),
    ]);

    const pageItems: WorkspaceSearchResultItem[] = pagesRaw.map((p) => ({
      id: p.id,
      type: "page" as const,
      title: p.title,
      snippet: null,
      pageId: p.id,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));

    // ------------------------------------------------------------------
    // 2. Search Blocks (JSON content — raw SQL for ILIKE on cast)
    //
    //    Block.content is a JSON column. To perform a textual search we
    //    cast it to TEXT and use ILIKE.  Prisma doesn't support ILIKE on
    //    Json fields natively, so we use `$queryRawUnsafe` with a
    //    parameterised query.
    //
    //    Permission scoping: only blocks whose parent page passes the
    //    same permission filter are returned.
    // ------------------------------------------------------------------

    // Step 2a — Collect IDs of pages the user can access (already non-archived).
    //           We need these to scope the block raw query.
    const accessiblePageIds = await prisma.workspacePage.findMany({
      where: pagePermissionFilter,
      select: { id: true },
    });
    const accessibleIds = accessiblePageIds.map((p) => p.id);

    let blockItems: WorkspaceSearchResultItem[] = [];
    let blocksTotal = 0;

    if (accessibleIds.length > 0) {
      // Build a comma-separated list of quoted IDs for the IN clause.
      // IDs are CUIDs (alphanumeric) — safe from injection. We still use
      // parameterised binding for the ILIKE pattern.
      const idPlaceholders = accessibleIds.map((_, i) => `$${i + 3}`).join(", ");
      const likePattern = `%${q}%`;

      const countQuery = `
        SELECT COUNT(*)::int AS "total"
        FROM "WorkspaceBlock"
        WHERE "organizationId" = $1
          AND "pageId" IN (${idPlaceholders})
          AND CAST("content" AS TEXT) ILIKE $2
      `;

      const dataQuery = `
        SELECT "id", "type", "content", "pageId", "createdAt", "updatedAt"
        FROM "WorkspaceBlock"
        WHERE "organizationId" = $1
          AND "pageId" IN (${idPlaceholders})
          AND CAST("content" AS TEXT) ILIKE $2
        ORDER BY "updatedAt" DESC
        LIMIT $${accessibleIds.length + 3}
        OFFSET $${accessibleIds.length + 4}
      `;

      const queryParams = [organizationId, likePattern, ...accessibleIds];

      const countResult = await prisma.$queryRawUnsafe<
        { total: number }[]
      >(countQuery, ...queryParams);
      blocksTotal = countResult[0]?.total ?? 0;

      const blocksRaw = await prisma.$queryRawUnsafe<
        {
          id: string;
          type: string;
          content: unknown;
          pageId: string;
          createdAt: Date;
          updatedAt: Date;
        }[]
      >(dataQuery, ...queryParams, limit, offset);

      blockItems = blocksRaw.map((b) => {
        // Extract a textual snippet from the JSON content
        const contentStr =
          typeof b.content === "string"
            ? b.content
            : JSON.stringify(b.content);
        const snippet =
          contentStr.length > 200 ? contentStr.slice(0, 200) + "…" : contentStr;

        return {
          id: b.id,
          type: "block" as const,
          title: `${b.type} block`,
          snippet,
          pageId: b.pageId,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        };
      });
    }

    // ------------------------------------------------------------------
    // 3. Search Databases (name ILIKE)
    //
    //    Permission scoping: only databases whose parent page passes the
    //    permission filter are returned.
    // ------------------------------------------------------------------
    const databaseWhere: Prisma.WorkspaceDatabaseWhereInput = {
      organizationId,
      name: { contains: q, mode: "insensitive" },
      page: pagePermissionFilter,
    };

    const [databasesRaw, databasesTotal] = await Promise.all([
      prisma.workspaceDatabase.findMany({
        where: databaseWhere,
        select: {
          id: true,
          name: true,
          pageId: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: "desc" },
        skip: offset,
        take: limit,
      }),
      prisma.workspaceDatabase.count({ where: databaseWhere }),
    ]);

    const databaseItems: WorkspaceSearchResultItem[] = databasesRaw.map(
      (d) => ({
        id: d.id,
        type: "database" as const,
        title: d.name,
        snippet: null,
        pageId: d.pageId,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      }),
    );

    // ------------------------------------------------------------------
    // Assemble response
    // ------------------------------------------------------------------
    return {
      query: q,
      page,
      limit,
      results: {
        pages: { items: pageItems, total: pagesTotal },
        blocks: { items: blockItems, total: blocksTotal },
        databases: { items: databaseItems, total: databasesTotal },
      },
      totalResults: pagesTotal + blocksTotal + databasesTotal,
    };
  }
}

export const workspaceSearchService = new WorkspaceSearchService();
