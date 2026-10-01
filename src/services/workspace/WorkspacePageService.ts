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

export interface UpdatePageInput {
  title?: string;
  icon?: string | null;
  coverImage?: string | null;
  parentId?: string | null;
}

export interface UpdateSettingsInput {
  settings?: any;
  isLocked?: boolean;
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

  /**
   * Update a page (PATCH) with cycle prevention for parentId
   */
  async updatePage(id: string, data: UpdatePageInput, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id, organizationId },
    });
    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }
    if (page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    if (data.parentId !== undefined) {
      if (data.parentId === id) {
        throw AppError.badRequest("A page cannot be its own parent.");
      }
      if (data.parentId) {
        const parent = await prisma.workspacePage.findFirst({
          where: { id: data.parentId, organizationId },
        });
        if (!parent) {
          throw AppError.notFound("Parent page not found.");
        }

        // Cycle prevention: walk up the tree
        let currentParentId: string | null = parent.parentId;
        while (currentParentId) {
          if (currentParentId === id) {
            throw AppError.badRequest(
              "Cycle detected: Cannot set parent to a descendant of this page."
            );
          }
          const nextParent = await prisma.workspacePage.findUnique({
            where: { id: currentParentId },
            select: { parentId: true },
          });
          currentParentId = nextParent?.parentId || null;
        }
      }
    }

    const updated = await prisma.workspacePage.update({
      where: { id },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.icon !== undefined && { icon: data.icon }),
        ...(data.coverImage !== undefined && { coverImage: data.coverImage }),
        ...(data.parentId !== undefined && { parentId: data.parentId }),
      },
    });

    // Auto-create a version history snapshot
    try {
      const { workspaceRevisionService } = require('./WorkspaceRevisionService');
      await workspaceRevisionService.createRevision(id, updated.createdById, organizationId);
    } catch(e) { console.error('Failed to create revision', e); }

    return updated;
  }

  /**
   * Update page settings and lock status
   */
  async updateSettings(id: string, data: UpdateSettingsInput, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id, organizationId },
    });
    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }

    return await prisma.workspacePage.update({
      where: { id },
      data: {
        ...(data.settings !== undefined && { settings: data.settings }),
        ...(data.isLocked !== undefined && { isLocked: data.isLocked }),
      },
    });
  }

  /**
   * Archive a page and all its descendants (Soft Delete)
   */
  async archivePage(id: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id, organizationId },
    });
    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }
    if (page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    const descendantIds: string[] = [];
    const findDescendants = async (parentId: string) => {
      const children = await prisma.workspacePage.findMany({
        where: { parentId, organizationId },
        select: { id: true },
      });
      for (const child of children) {
        descendantIds.push(child.id);
        await findDescendants(child.id);
      }
    };
    await findDescendants(id);

    const idsToArchive = [id, ...descendantIds];

    await prisma.workspacePage.updateMany({
      where: { id: { in: idsToArchive }, organizationId },
      data: { isArchived: true },
    });

    return { success: true, archivedCount: idsToArchive.length };
  }

  /**
   * Get all archived pages (Trash)
   */
  async getTrash(organizationId: string) {
    return prisma.workspacePage.findMany({
      where: { organizationId, isArchived: true },
      orderBy: { updatedAt: "desc" },
    });
  }

  /**
   * Restore a page. Handles orphans by restoring them to the root.
   */
  async restorePage(id: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id, organizationId },
    });
    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }
    if (page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    let newParentId = page.parentId;
    if (newParentId) {
      const parent = await prisma.workspacePage.findUnique({
        where: { id: newParentId },
      });
      if (!parent || parent.isArchived) {
        newParentId = null; // orphan handled
      }
    }

    return prisma.workspacePage.update({
      where: { id },
      data: { isArchived: false, parentId: newParentId },
    });
  }

  /**
   * Permanently delete a page.
   */
  async permanentDeletePage(id: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id, organizationId },
    });
    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }
    if (page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    await prisma.workspacePage.delete({
      where: { id },
    });
    return { success: true };
  }

  /**
   * Duplicate a page (Massive $transaction deep cloning engine)
   */
  async duplicatePage(id: string, userId: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id, organizationId },
      include: {
        blocks: true,
        database: {
          include: {
            properties: true,
            views: true,
            rows: true,
          },
        },
      },
    });

    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }

    return await prisma.$transaction(
      async (tx) => {
        // 1. Clone page metadata
        const newPage = await tx.workspacePage.create({
          data: {
            title: `${page.title} (Copy)`,
            icon: page.icon,
            coverImage: page.coverImage,
            parentId: page.parentId,
            createdById: userId,
            organizationId,
          },
        });

        // 2. Clone blocks maintaining hierarchy using topological sort
        const rootBlocks = [];
        const childrenMap = new Map<string, typeof page.blocks>();

        for (const b of page.blocks) {
          if (!b.parentBlockId) {
            rootBlocks.push(b);
          } else {
            if (!childrenMap.has(b.parentBlockId)) {
              childrenMap.set(b.parentBlockId, []);
            }
            childrenMap.get(b.parentBlockId)!.push(b);
          }
        }

        const createdBlocks = new Map<string, string>();
        const queue = [...rootBlocks];

        // Process level by level
        while (queue.length > 0) {
          const currentBatch = queue.splice(0, queue.length);
          const newlyCreated = await Promise.all(
            currentBatch.map((b) =>
              tx.workspaceBlock.create({
                data: {
                  type: b.type,
                  content: b.content as any,
                  position: b.position,
                  pageId: newPage.id,
                  organizationId,
                  parentBlockId: b.parentBlockId
                    ? createdBlocks.get(b.parentBlockId)
                    : null,
                },
                select: { id: true },
              })
            )
          );

          for (let i = 0; i < currentBatch.length; i++) {
            const oldId = currentBatch[i].id;
            const newId = newlyCreated[i].id;
            createdBlocks.set(oldId, newId);

            const children = childrenMap.get(oldId);
            if (children) {
              queue.push(...children);
            }
          }
        }

        // 3. Clone database inline
        if (page.database) {
          const oldDb = page.database;
          const newDb = await tx.workspaceDatabase.create({
            data: {
              name: oldDb.name,
              pageId: newPage.id,
              organizationId,
            },
          });

          if (oldDb.properties.length > 0) {
            await tx.databaseProperty.createMany({
              data: oldDb.properties.map((p) => ({
                name: p.name,
                type: p.type,
                options: p.options as any,
                databaseId: newDb.id,
              })),
            });
          }

          if (oldDb.views.length > 0) {
            await tx.databaseView.createMany({
              data: oldDb.views.map((v) => ({
                name: v.name,
                type: v.type,
                config: v.config as any,
                databaseId: newDb.id,
              })),
            });
          }

          if (oldDb.rows.length > 0) {
            await tx.databaseRow.createMany({
              data: oldDb.rows.map((r) => ({
                data: r.data as any,
                databaseId: newDb.id,
                organizationId,
              })),
            });
          }
        }

        return newPage;
      },
      {
        maxWait: 15000,
        timeout: 30000, // accommodate 10,000 blocks cloning if necessary
      }
    );
  }
  async serializePageContent(pageId: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
      include: {
        blocks: {
          orderBy: { position: 'asc' }
        }
      }
    });

    if (!page) {
      throw AppError.notFound("Page not found");
    }

    let serialized = `# ${page.title}\n\n`;
    if (page.icon) serialized += `Icon: ${page.icon}\n`;
    
    for (const block of page.blocks) {
      const content = block.content as any;
      const text = content?.text || '';
      
      switch(block.type) {
        case 'HEADING':
          serialized += `${'#'.repeat(content.level || 1)} ${text}\n`;
          break;
        case 'BULLET_LIST':
          serialized += `- ${text}\n`;
          break;
        case 'NUMBERED_LIST':
          serialized += `1. ${text}\n`;
          break;
        case 'QUOTE':
          serialized += `> ${text}\n`;
          break;
        case 'CODE':
          serialized += `\`\`\`${content.language || ''}\n${text}\n\`\`\`\n`;
          break;
        case 'DIVIDER':
          serialized += `---\n`;
          break;
        default:
          serialized += `${text}\n\n`;
      }
    }

    return {
      title: page.title,
      icon: page.icon,
      markdown: serialized,
      rawBlocks: page.blocks,
    };
  }

  async getAiContext(pageId: string, organizationId: string) {
    const serialized = await this.serializePageContent(pageId, organizationId);
    
    return {
      title: serialized.title,
      markdown: serialized.markdown,
      // Minimal metadata explicitly for AI
      contextId: pageId,
      timestamp: new Date().toISOString()
    };
  }
  async translatePage(pageId: string, organizationId: string, targetLanguage: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
      include: {
        blocks: {
          orderBy: { position: 'asc' }
        }
      }
    });

    if (!page) {
      throw AppError.notFound("Page not found");
    }

    const { modelRouter } = require("../ai/core/modelRouter");

    const translatedBlocks = [];

    for (const block of page.blocks) {
      const content = block.content as any;
      const text = content?.text || '';

      if (text && block.type !== 'CODE') {
        const prompt = `Translate the following text into ${targetLanguage}. Maintain the exact same formatting, tone, and any Markdown links/markup. Return ONLY the translated text.\n\n${text}`;
        
        try {
          const res = await modelRouter.routeCompletion({
            tier: "FAST",
            userPrompt: prompt,
            jsonFormat: false
          });
          
          translatedBlocks.push({
            ...block,
            content: {
              ...content,
              text: res.data?.trim() || text
            }
          });
        } catch (e) {
          console.error("Translation failed for block", block.id, e);
          translatedBlocks.push(block);
        }
      } else {
        translatedBlocks.push(block);
      }
    }

    return {
      title: page.title, // Optionally translate title too
      blocks: translatedBlocks,
    };
  }

  async turnIntoWiki(pageId: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId }
    });

    if (!page) {
      throw AppError.notFound("Page not found");
    }

    const currentSettings = (page.settings as any) || {};

    return await prisma.workspacePage.update({
      where: { id: pageId },
      data: {
        settings: {
          ...currentSettings,
          isWiki: true,
          wikiConvertedAt: new Date().toISOString()
        }
      }
    });
  }
}

export const workspacePageService = new WorkspacePageService();
