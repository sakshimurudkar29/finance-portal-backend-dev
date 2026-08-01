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

const optionalText = z.string().trim().min(1).max(500).nullable().optional();
const myCompanySchema = z.object({
  companyName: z.string().trim().min(2).max(120).optional(), legalName: optionalText, businessType: optionalText,
  incorporationDate: z.coerce.date().nullable().optional(), addressLine1: optionalText, addressLine2: optionalText,
  city: optionalText, state: optionalText, pincode: z.string().trim().min(3).max(20).nullable().optional(), country: optionalText,
  phone: z.string().trim().min(7).max(25).nullable().optional(), email: z.string().trim().email().nullable().optional(), website: z.string().trim().url().nullable().optional(),
  gstNumber: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, "Invalid GST number").nullable().optional(),
  panNumber: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, "Invalid PAN number").nullable().optional(), cinNumber: optionalText,
  bankName: optionalText, accountHolderName: optionalText, accountNumber: z.string().trim().min(4).max(64).nullable().optional(),
  ifscCode: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC code").nullable().optional(),
});

function serializeMyCompany<T extends { name: string }>(organization: T) {
  return { ...organization, companyName: organization.name };
}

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
 * /organizations/my-company:
 *   get:
 *     tags: [Organizations]
 *     summary: Get the current organization's My Company profile
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: My Company profile }
 */
organizationsRouter.get("/my-company", async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) return next(AppError.badRequest("Organization ID missing"));
    const organization = await prisma.organization.findUnique({ where: { id: organizationId } });
    if (!organization) return next(AppError.notFound("Organization not found"));
    return res.json(serializeMyCompany(organization));
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /organizations/my-company:
 *   patch:
 *     tags: [Organizations]
 *     summary: Update the current organization's My Company profile
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               companyName: { type: string }
 *               legalName: { type: string, nullable: true }
 *               businessType: { type: string, nullable: true }
 *               incorporationDate: { type: string, format: date, nullable: true }
 *               addressLine1: { type: string, nullable: true }
 *               addressLine2: { type: string, nullable: true }
 *               city: { type: string, nullable: true }
 *               state: { type: string, nullable: true }
 *               pincode: { type: string, nullable: true }
 *               country: { type: string, nullable: true }
 *               phone: { type: string, nullable: true }
 *               email: { type: string, format: email, nullable: true }
 *               website: { type: string, format: uri, nullable: true }
 *               gstNumber: { type: string, nullable: true, description: Optional GST number. }
 *               panNumber: { type: string, nullable: true }
 *               cinNumber: { type: string, nullable: true }
 *               bankName: { type: string, nullable: true }
 *               accountHolderName: { type: string, nullable: true }
 *               accountNumber: { type: string, nullable: true }
 *               ifscCode: { type: string, nullable: true }
 *     responses:
 *       200: { description: My Company profile updated }
 */
organizationsRouter.patch("/my-company", async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) return next(AppError.badRequest("Organization ID missing"));
    if (!["ADMIN", "CEO"].includes(req.user!.role)) return next(AppError.forbidden("Only organization administrators can update My Company"));
    const input = myCompanySchema.parse(req.body);
    const { companyName, ...profile } = input;
    const organization = await prisma.organization.update({ where: { id: organizationId }, data: { ...profile, ...(companyName !== undefined ? { name: companyName } : {}) } });
    return res.json(serializeMyCompany(organization));
  } catch (err) { return next(err); }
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
