import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { workspacePageService } from "./WorkspacePageService";

export class WorkspaceRevisionService {
  async getRevisions(pageId: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
    });

    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }

    return await prisma.pageRevision.findMany({
      where: { pageId, organizationId },
      orderBy: { createdAt: 'desc' },
      include: {
        editedBy: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async restoreRevision(pageId: string, revisionId: string, userId: string, organizationId: string) {
    const revision = await prisma.pageRevision.findFirst({
      where: { id: revisionId, pageId, organizationId },
    });

    if (!revision) {
      throw AppError.notFound("Revision not found.");
    }

    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
    });

    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }

    if (page.isLocked) {
      throw AppError.badRequest("Cannot restore a locked page.");
    }

    const snapshot = revision.snapshot as any;

    // Restore page fields
    await prisma.workspacePage.update({
      where: { id: pageId },
      data: {
        title: snapshot.title,
        icon: snapshot.icon,
        coverImage: snapshot.coverImage,
      },
    });

    // Delete existing blocks and restore from snapshot
    await prisma.workspaceBlock.deleteMany({
      where: { pageId },
    });

    if (snapshot.blocks && Array.isArray(snapshot.blocks)) {
      // Re-create blocks recursively or flat if we have parent Block IDs
      // Assuming snapshot stores flat list of blocks with their types and content
      for (const block of snapshot.blocks) {
        await prisma.workspaceBlock.create({
          data: {
            id: block.id,
            type: block.type,
            content: block.content,
            position: block.position,
            pageId,
            organizationId,
            parentBlockId: block.parentBlockId || null,
          }
        });
      }
    }

    // Do NOT trigger infinite loop of new revisions, so we do not create a PageRevision here

    return { success: true, message: "Revision restored successfully." };
  }

  async createRevision(pageId: string, userId: string, organizationId: string) {
    // Called implicitly when page is significantly edited, or manually
    const page = await workspacePageService.getPageById(pageId, organizationId);
    
    await prisma.pageRevision.create({
      data: {
        pageId,
        editedById: userId,
        organizationId,
        snapshot: {
          title: page.title,
          icon: page.icon,
          coverImage: page.coverImage,
          blocks: page.blocks,
        },
      },
    });
  }
}

export const workspaceRevisionService = new WorkspaceRevisionService();
