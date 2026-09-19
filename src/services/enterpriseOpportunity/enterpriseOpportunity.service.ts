import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { EnterpriseOpportunityInput, SharedOwnerInput } from "./types";

export class EnterpriseOpportunityService {
  /**
   * Regions that mandate a legal entity for contracting and compliance
   */
  public static readonly REGIONS_REQUIRING_LEGAL_ENTITY = new Set([
    "EMEA",
    "APAC",
    "LATAM",
    "DACH",
    "INDIA",
    "UK",
    "EU",
  ]);

  /**
   * Validate all enterprise opportunity fields and relations
   */
  public static async validateEnterpriseDeal(
    organizationId: string,
    input: EnterpriseOpportunityInput
  ): Promise<void> {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    // 1. Legal Entity Validation
    if (input.region) {
      const normalizedRegion = input.region.trim().toUpperCase();
      if (
        this.REGIONS_REQUIRING_LEGAL_ENTITY.has(normalizedRegion) &&
        !input.legalEntityId
      ) {
        throw AppError.badRequest(
          `Enterprise deals in region "${input.region}" require a registered legal entity.`
        );
      }
    }

    if (input.legalEntityId) {
      const legalEntity = await (prisma as any).legalEntity.findFirst({
        where: {
          id: input.legalEntityId,
          organizationId,
        },
      });

      if (!legalEntity) {
        throw AppError.badRequest("Invalid or inaccessible legal entity specified");
      }

      if (!legalEntity.isActive) {
        throw AppError.badRequest(
          `Legal entity "${legalEntity.name}" is inactive and cannot be assigned to new deals.`
        );
      }
    }

    // 2. Product Validation
    if (input.productId) {
      const product = await prisma.product.findFirst({
        where: {
          id: input.productId,
          organizationId,
        },
      });

      if (!product) {
        throw AppError.badRequest("Invalid or inaccessible product specified");
      }
    }

    // 3. Parent Subscription Validation
    if (input.parentSubscriptionId) {
      const subscription = await prisma.subscription.findFirst({
        where: {
          id: input.parentSubscriptionId,
          organizationId,
        },
      });

      if (!subscription) {
        throw AppError.badRequest("Invalid or inaccessible parent subscription specified");
      }
    }

    // 4. Partner Split Validation
    if (input.partnerSplitPercentage !== undefined && input.partnerSplitPercentage !== null) {
      if (input.partnerSplitPercentage < 0 || input.partnerSplitPercentage > 100) {
        throw AppError.badRequest("Partner split percentage must be between 0 and 100");
      }
    }

    // 5. Shared Ownership Validation
    if (input.sharedOwners && input.sharedOwners.length > 0) {
      const partnerSplit = input.partnerSplitPercentage ?? 0;
      let totalSplit = partnerSplit;

      const userIds = new Set<string>();
      for (const so of input.sharedOwners) {
        if (so.splitPercentage < 0 || so.splitPercentage > 100) {
          throw AppError.badRequest("Shared owner split percentage must be between 0 and 100");
        }
        if (userIds.has(so.userId)) {
          throw AppError.badRequest(`Duplicate shared owner user ID "${so.userId}"`);
        }
        userIds.add(so.userId);
        totalSplit += so.splitPercentage;
      }

      if (totalSplit > 100.0) {
        throw AppError.badRequest(
          `Total ownership split (${totalSplit}%) exceeds the 100% threshold.`
        );
      }

      // Verify all shared owners belong to the organization
      const validUsers = await prisma.user.findMany({
        where: {
          id: { in: Array.from(userIds) },
          organizationId,
        },
        select: { id: true },
      });

      if (validUsers.length !== userIds.size) {
        throw AppError.badRequest(
          "One or more shared owners do not belong to this organization"
        );
      }
    }
  }

  /**
   * Persist shared ownership splits for a deal
   */
  public static async syncSharedOwners(
    dealId: string,
    organizationId: string,
    sharedOwners: SharedOwnerInput[]
  ) {
    // Delete existing shared owners
    await (prisma as any).dealSharedOwner.deleteMany({
      where: {
        dealId,
        organizationId,
      },
    });

    if (sharedOwners.length === 0) return [];

    // Create new shared owners
    const created = [];
    for (const so of sharedOwners) {
      const record = await (prisma as any).dealSharedOwner.create({
        data: {
          dealId,
          organizationId,
          userId: so.userId,
          role: so.role || "CO_OWNER",
          splitPercentage: so.splitPercentage,
        },
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
        },
      });
      created.push(record);
    }

    return created;
  }

  /**
   * Get shared owners for a deal
   */
  public static async getSharedOwners(dealId: string, organizationId: string) {
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, organizationId },
      select: { id: true },
    });

    if (!deal) {
      throw AppError.notFound("Deal not found");
    }

    return (prisma as any).dealSharedOwner.findMany({
      where: { dealId, organizationId },
      include: {
        user: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { splitPercentage: "desc" },
    });
  }

  /**
   * Add or update a shared owner on a deal
   */
  public static async addSharedOwner(
    dealId: string,
    organizationId: string,
    input: SharedOwnerInput
  ) {
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, organizationId },
      include: {
        sharedOwners: true,
      },
    });

    if (!deal) {
      throw AppError.notFound("Deal not found");
    }

    // Verify user belongs to organization
    const user = await prisma.user.findFirst({
      where: { id: input.userId, organizationId },
    });
    if (!user) {
      throw AppError.badRequest("User does not belong to this organization");
    }

    // Check split capacity
    const otherSplits = deal.sharedOwners
      .filter((so: any) => so.userId !== input.userId)
      .reduce((sum: number, so: any) => sum + so.splitPercentage, 0);

    const partnerSplit = deal.partnerSplitPercentage ?? 0;
    const totalNew = otherSplits + partnerSplit + input.splitPercentage;
    if (totalNew > 100.0) {
      throw AppError.badRequest(
        `Total split (${totalNew}%) would exceed 100% threshold.`
      );
    }

    // Upsert shared owner
    const existing = deal.sharedOwners.find((so: any) => so.userId === input.userId);
    if (existing) {
      return (prisma as any).dealSharedOwner.update({
        where: { id: existing.id },
        data: {
          role: input.role || existing.role,
          splitPercentage: input.splitPercentage,
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      });
    }

    return (prisma as any).dealSharedOwner.create({
      data: {
        dealId,
        organizationId,
        userId: input.userId,
        role: input.role || "CO_OWNER",
        splitPercentage: input.splitPercentage,
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    });
  }

  /**
   * Remove a shared owner from a deal
   */
  public static async removeSharedOwner(
    dealId: string,
    organizationId: string,
    sharedOwnerId: string
  ) {
    const record = await (prisma as any).dealSharedOwner.findFirst({
      where: {
        id: sharedOwnerId,
        dealId,
        organizationId,
      },
    });

    if (!record) {
      throw AppError.notFound("Shared owner record not found");
    }

    await (prisma as any).dealSharedOwner.delete({
      where: { id: sharedOwnerId },
    });

    return { success: true, message: "Shared owner removed" };
  }
}

