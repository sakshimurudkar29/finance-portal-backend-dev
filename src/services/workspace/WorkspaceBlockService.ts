import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { WorkspaceBlockType, Prisma } from "@prisma/client";

export interface CreateBlockInput {
  pageId: string;
  type: WorkspaceBlockType;
  content?: any;
  position?: number;
  parentBlockId?: string;
}

export interface UpdateBlockInput {
  type?: WorkspaceBlockType;
  content?: any;
}

export interface ReorderBlockInput {
  id: string;
  position: number;
}

export class WorkspaceBlockService {
  /**
   * Create a new block.
   * If no position is provided, calculate max(position) + 1.0.
   */
  async createBlock(
    data: CreateBlockInput,
    organizationId: string
  ) {
    // Validate page exists and belongs to organization
    const page = await prisma.workspacePage.findFirst({
      where: { id: data.pageId, organizationId },
      select: { id: true, isLocked: true },
    });
    if (!page) {
      throw AppError.notFound("Page not found or belongs to another organization.");
    }
    if (page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    if (data.parentBlockId) {
      const parentBlock = await prisma.workspaceBlock.findFirst({
        where: { id: data.parentBlockId, pageId: data.pageId, organizationId },
        select: { id: true },
      });
      if (!parentBlock) {
        throw AppError.notFound("Parent block not found.");
      }
    }

    let position = data.position;
    if (position === undefined) {
      const maxPositionBlock = await prisma.workspaceBlock.findFirst({
        where: { pageId: data.pageId, parentBlockId: data.parentBlockId || null },
        orderBy: { position: "desc" },
        select: { position: true },
      });
      position = maxPositionBlock ? maxPositionBlock.position + 1.0 : 0;
    }

    return prisma.workspaceBlock.create({
      data: {
        pageId: data.pageId,
        type: data.type,
        content: data.content ?? {},
        position,
        parentBlockId: data.parentBlockId,
        organizationId,
      },
    });
  }

  /**
   * Update block content or type (Autosave-friendly)
   */
  async updateBlock(
    blockId: string,
    data: UpdateBlockInput,
    organizationId: string
  ) {
    const block = await prisma.workspaceBlock.findFirst({
      where: { id: blockId, organizationId },
      include: { page: { select: { isLocked: true } } },
    });
    if (!block) {
      throw AppError.notFound("Block not found.");
    }
    if (block.page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    return prisma.workspaceBlock.update({
      where: { id: blockId },
      data: {
        ...(data.type && { type: data.type }),
        ...(data.content !== undefined && { content: data.content }),
      },
    });
  }

  /**
   * Delete block
   * Cascades to nested blocks automatically due to schema.
   */
  async deleteBlock(blockId: string, organizationId: string) {
    const block = await prisma.workspaceBlock.findFirst({
      where: { id: blockId, organizationId },
      include: { page: { select: { isLocked: true } } },
    });
    if (!block) {
      throw AppError.notFound("Block not found.");
    }
    if (block.page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    await prisma.workspaceBlock.delete({
      where: { id: blockId },
    });

    return { success: true };
  }

  /**
   * Bulk update positions
   */
  async reorderBlocks(
    pageId: string,
    updates: ReorderBlockInput[],
    organizationId: string
  ) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
      select: { id: true, isLocked: true },
    });
    if (!page) {
      throw AppError.notFound("Page not found or belongs to another organization.");
    }
    if (page.isLocked) {
      throw AppError.badRequest("Page is locked and cannot be edited.");
    }

    const blockIds = updates.map((u) => u.id);
    if (blockIds.length > 0) {
      const existingBlocks = await prisma.workspaceBlock.findMany({
        where: {
          id: { in: blockIds },
          pageId,
          organizationId,
        },
        select: { id: true },
      });
      const validBlockIds = new Set(existingBlocks.map((b) => b.id));
      for (const id of blockIds) {
        if (!validBlockIds.has(id)) {
          throw AppError.notFound(`Block ${id} not found on this page`);
        }
      }
    }

    // Execute in transaction
    await prisma.$transaction(
      updates.map((update) =>
        prisma.workspaceBlock.update({
          where: { id: update.id },
          data: { position: update.position },
        })
      )
    );

    return { success: true };
  }
}

export const workspaceBlockService = new WorkspaceBlockService();
