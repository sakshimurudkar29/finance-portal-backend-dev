import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

export class WorkspaceCommentService {
  async createComment(pageId: string, blockId: string | null | undefined, content: string, userId: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
    });

    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }

    if (blockId) {
      const block = await prisma.workspaceBlock.findFirst({
        where: { id: blockId, pageId },
      });
      if (!block) {
        throw AppError.notFound("Workspace block not found.");
      }
    }

    return await prisma.workspaceComment.create({
      data: {
        content,
        pageId,
        blockId: blockId || null,
        authorId: userId,
        organizationId,
      },
      include: {
        author: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async getComments(pageId: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
    });

    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }

    return await prisma.workspaceComment.findMany({
      where: { pageId, organizationId },
      include: {
        author: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async updateComment(commentId: string, data: { content?: string, resolvedAt?: string | null }, userId: string, organizationId: string) {
    const comment = await prisma.workspaceComment.findFirst({
      where: { id: commentId, organizationId },
    });

    if (!comment) {
      throw AppError.notFound("Comment not found.");
    }

    // Optional: add authorization check (only author or admin can edit)
    if (comment.authorId !== userId) {
      throw AppError.forbidden("You can only edit your own comments.");
    }

    return await prisma.workspaceComment.update({
      where: { id: commentId },
      data: {
        ...(data.content !== undefined && { content: data.content }),
        ...(data.resolvedAt !== undefined && { resolvedAt: data.resolvedAt ? new Date(data.resolvedAt) : null }),
      },
    });
  }

  async deleteComment(commentId: string, userId: string, organizationId: string) {
    const comment = await prisma.workspaceComment.findFirst({
      where: { id: commentId, organizationId },
    });

    if (!comment) {
      throw AppError.notFound("Comment not found.");
    }

    if (comment.authorId !== userId) {
      throw AppError.forbidden("You can only delete your own comments.");
    }

    await prisma.workspaceComment.delete({
      where: { id: commentId },
    });

    return { success: true };
  }
}

export const workspaceCommentService = new WorkspaceCommentService();
