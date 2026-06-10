import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { signAccessToken, signRefreshToken } from "../middleware/auth";
import { AppError, ErrorCode } from "../shared/error";

export const organizationsRouter = Router();

const createOrganizationSchema = z.object({
  name: z.string().min(2).max(120),
  userId: z.string().min(1),
  companyAbout: z.string().optional(),
  businessType: z.string().optional(),
});

function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function generateOrgId() {
  const randomNum = Math.floor(10000 + Math.random() * 90000);
  return `ORG-${randomNum}`;
}

/**
 * @openapi
 * /organizations/create-org:
 *   post:
 *     tags: [Organizations]
 *     summary: Create an organization and link to the given user
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, userId]
 *             properties:
 *               name:
 *                 type: string
 *               userId:
 *                 type: string
 *               companyAbout:
 *                 type: string
 *               businessType:
 *                 type: string
 *     responses:
 *       201:
 *         description: Organization created
 *       404:
 *         description: User not found
 *       409:
 *         description: User already belongs to an organization
 */
organizationsRouter.post("/create-org", async (req, res, next) => {
  try {
    const { name, userId, companyAbout, businessType } = createOrganizationSchema.parse(req.body);

    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });

    if (!currentUser) {
      return next(AppError.notFound("User not found.", ErrorCode.USER_NOT_FOUND));
    }

    if (currentUser.organizationId) {
      return next(AppError.forbidden("You already belong to an organization."));
    }

    const normalizedSlug = slugify(name);
    const existingOrg = await prisma.organization.findFirst({
      where: {
        OR: [
          { name: { equals: name, mode: "insensitive" } },
          { slug: normalizedSlug },
        ],
      },
    });
 
    if (existingOrg) {
      const isDuplicateName = existingOrg.name.toLowerCase() === name.toLowerCase();
      return next(
        AppError.conflict(
          isDuplicateName
            ? `An organization with the name "${name}" already exists.`
            : `An organization with a similar name already exists. Please choose a different name.`,
          ErrorCode.ORGANIZATION_ALREADY_EXISTS,
        ),
      );
    }
    const orgId = generateOrgId();

    const result = await prisma.$transaction(async (transaction) => {
      const organization = await transaction.organization.create({
        data: {
          id: orgId,
          name,
          slug: normalizedSlug,
        },
      });

      const user = await transaction.user.update({
        where: { id: userId },
        data: {
          organizationId: organization.id,
          companyName: name,
          companyAbout: companyAbout ?? null,
          businessType: businessType ?? null,
        },
        include: {
          role: true,
          organization: true,
        },
      });

      await transaction.organizationMembership.upsert({
        where: {
          organizationId_userId: {
            organizationId: organization.id,
            userId,
          },
        },
        update: {
          roleId: currentUser.role.id,
          isActive: true,
        },
        create: {
          organizationId: organization.id,
          userId,
          roleId: currentUser.role.id,
          isActive: true,
        },
      });

      return { organization, user };
    });

    const accessToken = signAccessToken({
      userId: result.user.id,
      role: result.user.role.name,
      organizationId: result.user.organizationId,
    });
    const { token: refreshToken, hash } = signRefreshToken({
      userId: result.user.id,
      role: result.user.role.name,
      organizationId: result.user.organizationId,
    });

    await prisma.refreshToken.create({
      data: {
        userId: result.user.id,
        organizationId: result.user.organizationId,
        tokenHash: hash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    return res.status(201).json({
      organization: {
        id: result.organization.id,
        name: result.organization.name,
        slug: result.organization.slug,
        isActive: result.organization.isActive,
        createdAt: result.organization.createdAt,
        updatedAt: result.organization.updatedAt,
      },
      accessToken,
      refreshToken,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /organizations/get-orgs:
 *   get:
 *     tags: [Organizations]
 *     summary: List active organizations for authenticated user
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Organization membership list
 */
organizationsRouter.get("/get-orgs", async (req, res, next) => {
  try {
    const memberships = await prisma.organizationMembership.findMany({
      where: {
        userId: req.user!.userId,
        isActive: true,
      },
      include: {
        organization: true,
        role: true,
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    return res.json({
      organizations: memberships.map((membership) => ({
        id: membership.organization.id,
        name: membership.organization.name,
        slug: membership.organization.slug,
        isActive: membership.organization.isActive,
        role: membership.role.name,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /organizations/team-members:
 *   get:
 *     tags: [Organizations]
 *     summary: List active team members for the authenticated user's organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Team members list
 *       403:
 *         description: Organization context required
 */
organizationsRouter.get("/team-members", async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(
        new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context required. Please join or create an organization.",
          403,
        ),
      );
    }

    const members = await prisma.organizationMembership.findMany({
      where: {
        organizationId,
        isActive: true,
      },
      include: {
        user: true,
        role: true,
      },
      orderBy: { createdAt: "asc" },
    });

    return res.json({
      members: members.map((membership) => ({
        id: membership.user.id,
        name: membership.user.name,
        email: membership.user.email,
        designation: membership.user.designation,
        role: membership.role.name,
        joinedAt: membership.createdAt,
        isActive: membership.isActive,
      })),
    });
  } catch (err) {
    return next(err);
  }
});