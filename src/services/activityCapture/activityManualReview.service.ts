import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

export interface ListManualReviewsOptions {
  organizationId: string;
  status?: string;
  page?: number;
  limit?: number;
}

export interface ResolveManualReviewInput {
  organizationId: string;
  reviewId: string;
  reviewerId?: string;
  customerId?: string;
  dealId?: string;
  decision?: string;
  notes?: string;
}

export interface DismissManualReviewInput {
  organizationId: string;
  reviewId: string;
  reviewerId?: string;
  notes?: string;
}

export class ActivityManualReviewService {
  async listReviews(options: ListManualReviewsOptions, tx: any = defaultPrisma) {
    const { organizationId, status, page = 1, limit = 20 } = options;
    const skip = (page - 1) * limit;

    const where: any = { organizationId };
    if (status) {
      where.reviewStatus = status;
    }

    const [total, items] = await Promise.all([
      tx.activityManualReview.count({ where }),
      tx.activityManualReview.findMany({
        where,
        include: {
          activity: true,
          reviewedBy: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
    ]);

    return {
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getReviewById(organizationId: string, reviewId: string, tx: any = defaultPrisma) {
    const review = await tx.activityManualReview.findFirst({
      where: { id: reviewId, organizationId },
      include: {
        activity: true,
        reviewedBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!review) {
      throw AppError.notFound(`Manual review record '${reviewId}' not found.`);
    }

    return review;
  }

  async resolveReview(input: ResolveManualReviewInput, tx: any = defaultPrisma) {
    const { organizationId, reviewId, reviewerId, customerId, dealId, decision = "LINKED_EXISTING", notes } = input;

    const review = await tx.activityManualReview.findFirst({
      where: { id: reviewId, organizationId },
      include: { activity: true },
    });

    if (!review) {
      throw AppError.notFound(`Manual review record '${reviewId}' not found.`);
    }

    if (review.reviewStatus !== "PENDING") {
      throw AppError.badRequest(`Manual review '${reviewId}' is already ${review.reviewStatus}.`);
    }

    // Verify target customer belongs to tenant if provided
    if (customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: customerId, organizationId },
      });
      if (!customer) {
        throw AppError.notFound(`Customer '${customerId}' does not exist in this organization.`);
      }
    }

    // Verify target deal belongs to tenant if provided
    if (dealId) {
      const deal = await tx.deal.findFirst({
        where: { id: dealId, organizationId },
      });
      if (!deal) {
        throw AppError.notFound(`Deal '${dealId}' does not exist in this organization.`);
      }
    }

    const now = new Date();

    const activity = review.activity || (await tx.capturedActivity.findUnique({ where: { id: review.activityId } }));
    const existingReasons = activity?.identityMatchReasons || [];

    // Transactionally update activity and review record
    return await tx.$transaction ? await tx.$transaction(async (innerTx: any) => {
      await innerTx.capturedActivity.update({
        where: { id: review.activityId },
        data: {
          customerId: customerId || activity?.customerId,
          dealId: dealId || activity?.dealId,
          identityStatus: "RESOLVED",
          identityConfidence: 1.0,
          identityMatchReasons: [...existingReasons, "MANUAL_REVIEW_RESOLVED"],
        },
      });

      return await innerTx.activityManualReview.update({
        where: { id: reviewId },
        data: {
          reviewStatus: "RESOLVED",
          resolutionDecision: decision,
          resolvedCustomerId: customerId || null,
          resolvedDealId: dealId || null,
          reviewedById: reviewerId || null,
          reviewedAt: now,
          reviewNotes: notes || null,
        },
        include: { activity: true },
      });
    }) : await (async () => {
      await tx.capturedActivity.update({
        where: { id: review.activityId },
        data: {
          customerId: customerId || activity?.customerId,
          dealId: dealId || activity?.dealId,
          identityStatus: "RESOLVED",
          identityConfidence: 1.0,
          identityMatchReasons: [...existingReasons, "MANUAL_REVIEW_RESOLVED"],
        },
      });

      return await tx.activityManualReview.update({
        where: { id: reviewId },
        data: {
          reviewStatus: "RESOLVED",
          resolutionDecision: decision,
          resolvedCustomerId: customerId || null,
          resolvedDealId: dealId || null,
          reviewedById: reviewerId || null,
          reviewedAt: now,
          reviewNotes: notes || null,
        },
        include: { activity: true },
      });
    })();
  }

  async dismissReview(input: DismissManualReviewInput, tx: any = defaultPrisma) {
    const { organizationId, reviewId, reviewerId, notes } = input;

    const review = await tx.activityManualReview.findFirst({
      where: { id: reviewId, organizationId },
    });

    if (!review) {
      throw AppError.notFound(`Manual review record '${reviewId}' not found.`);
    }

    const now = new Date();

    return await tx.activityManualReview.update({
      where: { id: reviewId },
      data: {
        reviewStatus: "DISMISSED",
        resolutionDecision: "DISMISSED",
        reviewedById: reviewerId || null,
        reviewedAt: now,
        reviewNotes: notes || null,
      },
      include: { activity: true },
    });
  }
}

export const activityManualReviewService = new ActivityManualReviewService();
