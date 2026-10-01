import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

export class WorkspaceAnalyticsService {
  async recordEvent(pageId: string, userId: string, organizationId: string, eventType: string) {
    // Deduplication logic: Check if the user already triggered this event recently (e.g., last 5 minutes)
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const recentEvent = await prisma.pageAnalyticsEvent.findFirst({
      where: {
        pageId,
        userId,
        eventType,
        createdAt: { gte: fiveMinutesAgo },
      },
    });

    if (recentEvent) {
      return { success: true, message: "Event deduplicated" };
    }

    const event = await prisma.pageAnalyticsEvent.create({
      data: {
        pageId,
        userId,
        organizationId,
        eventType,
      },
    });
    return { success: true, data: event };
  }

  async getAnalytics(pageId: string, organizationId: string) {
    // Ensure the page belongs to the org
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
    });

    if (!page) {
      throw AppError.notFound("Workspace page not found.");
    }

    const views = await prisma.pageAnalyticsEvent.count({
      where: { pageId, eventType: 'view', organizationId },
    });

    const edits = await prisma.pageAnalyticsEvent.count({
      where: { pageId, eventType: 'edit', organizationId },
    });

    const uniqueViewers = await prisma.pageAnalyticsEvent.groupBy({
      by: ['userId'],
      where: { pageId, eventType: 'view', organizationId },
    });

    return {
      pageId,
      totalViews: views,
      totalEdits: edits,
      totalComments: 0,
      uniqueViewers: uniqueViewers.length,
      recentActivity: []
    };
  }
}

export const workspaceAnalyticsService = new WorkspaceAnalyticsService();
