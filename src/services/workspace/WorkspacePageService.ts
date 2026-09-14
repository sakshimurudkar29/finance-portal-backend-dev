import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import type { Prisma } from "@prisma/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CreatePageInput {
  title: string;
  icon?: string;
  coverImage?: string;
  parentId?: string;
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class WorkspacePageService {
  /**
   * Create a new workspace page.
   *
   * If `parentId` is supplied the parent page must belong to the same
   * organization — a cross-tenant parent reference is rejected with 404.
   */
  async createPage(
    data: CreatePageInput,
    organizationId: string,
    userId: string,
  ) {
    if (!data.title || typeof data.title !== 'string' || data.title.trim() === '') {
      throw AppError.badRequest("Missing required field: title.");
    }
    if (!organizationId || typeof organizationId !== 'string' || organizationId.trim() === '') {
      throw AppError.badRequest("Missing required field: organizationId.");
    }
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      throw AppError.badRequest("Missing required field: createdById.");
    }
    if (data.parentId !== undefined && data.parentId !== null) {
      const validIdFormat = /^[0-9a-zA-Z-]+$/;
      if (typeof data.parentId !== 'string' || !validIdFormat.test(data.parentId)) {
        throw AppError.badRequest("Invalid UUID/string format for field: parentId.");
      }
    }

    // Validate parent ownership when nesting
    if (data.parentId) {
      const parent = await prisma.workspacePage.findFirst({
        where: { id: data.parentId, organizationId },
        select: { id: true },
      });
      if (!parent) {
        throw AppError.notFound(
          "Parent page not found or belongs to another organization.",
        );
      }
    }

    try {
      return await prisma.workspacePage.create({
        data: {
          title: data.title,
          icon: data.icon,
          coverImage: data.coverImage,
          parentId: data.parentId,
          createdById: userId,
          organizationId,
        },
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
        },
      });
    } catch (error: any) {
      if (error?.code) {
        console.error(`[Prisma Error] Code: ${error.code}`);
        if (error.code === 'P2002') {
          throw AppError.badRequest(`Unique constraint failed on field(s): ${error.meta?.target || 'unknown'}`);
        }
        if (error.code === 'P2003') {
          throw AppError.badRequest(`Foreign key constraint failed on field: ${error.meta?.field_name || 'unknown'}`);
        }
        if (error.code === 'P2025') {
          throw AppError.badRequest(`Record not found for a required relation.`);
        }
      }
      throw AppError.internal("A database error occurred during page creation.");
    }
  }

  /**
   * Fetch a single page with its blocks (ordered by position), immediate
   * child pages, and the embedded database (if any).
   */
  async getPageById(id: string, organizationId: string) {
    try {
      const page = await prisma.workspacePage.findFirst({
        where: { id, organizationId },
        include: {
          blocks: { orderBy: { position: "asc" } },
          children: {
            where: { isArchived: false },
            select: { id: true, title: true, icon: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          },
          database: true,
          createdBy: { select: { id: true, name: true, email: true } },
        },
      });

      if (!page) {
        throw AppError.notFound("Workspace page not found.");
      }

      return page;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      console.error("Database error fetching page details and blocks:", error);
      throw AppError.internal("A database error occurred while fetching page details.");
    }
  }

  /**
   * Return the organizational page tree.
   *
   * For performance the tree is **depth-limited** (default 3 levels).
   * Root pages (parentId === null, not archived) are fetched first, then
   * nested children are loaded recursively up to `maxDepth`.
   */
  async getPageTree(organizationId: string, maxDepth = 3) {
    try {
      // Build a nested include object up to `maxDepth` levels
      const buildChildrenInclude = (
        depth: number,
      ): Prisma.WorkspacePageInclude | undefined => {
        if (depth <= 0) return undefined;
        const nested = buildChildrenInclude(depth - 1);
        return {
          children: {
            where: { isArchived: false },
            select: {
              id: true,
              title: true,
              icon: true,
              parentId: true,
              createdAt: true,
              ...(nested ? { include: nested } : {}),
            } as Prisma.WorkspacePageSelect,
            orderBy: { createdAt: "asc" as const },
          },
        };
      };

      const childrenInclude = buildChildrenInclude(maxDepth);

      return await prisma.workspacePage.findMany({
        where: {
          organizationId,
          parentId: null,
          isArchived: false,
        },
        select: {
          id: true,
          title: true,
          icon: true,
          parentId: true,
          createdAt: true,
          ...(childrenInclude ?? {}),
        },
        orderBy: { createdAt: "asc" },
      });
    } catch (error: unknown) {
      // Log the underlying error for server-side observability without
      // exposing internals to the client or crashing the frontend.
      const message =
        error instanceof Error ? error.message : "Unknown database error";
      console.error(
        `[WorkspacePageService.getPageTree] Failed to fetch page tree for org="${organizationId}": ${message}`,
      );

      // Return an empty tree so the sidebar renders gracefully
      return [];
    }
  }
}

export const workspacePageService = new WorkspacePageService();
