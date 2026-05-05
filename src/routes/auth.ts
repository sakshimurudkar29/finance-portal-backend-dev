import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import {
  hashToken,
  requireAuth,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../middleware/auth";
import { authRateLimiter } from "../middleware/rateLimit";
import { AppError, ErrorCode } from "../shared/error";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const registerSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(8),
  role: z
    .enum(["ADMIN", "CEO", "CFO", "SALES_HEAD", "OPERATIONS_HEAD", "USER", "MANAGER", "SALES_USER"])
    .optional()
    .default("USER"),
  organizationId: z.string().min(1).optional(),
  designation: z.string().optional(),
  companyName: z.string().optional(),
  companyAbout: z.string().optional(),
  businessType: z.string().optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

function buildAuthResponse(user: {
  id: string;
  email: string;
  name: string;
  role: { name: string };
  organizationId: string | null;
  organization?: { id: string; name: string; slug: string } | null;
}) {
  const payload = {
    userId: user.id,
    role: user.role.name,
    organizationId: user.organizationId,
  };

  const accessToken = signAccessToken(payload);
  const { token: refreshToken, hash } = signRefreshToken(payload);

  return {
    token: accessToken,
    refreshToken,
    refreshTokenHash: hash,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role.name,
      organizationId: user.organizationId,
      organizationName: user.organization?.name ?? null,
      organizationSlug: user.organization?.slug ?? null,
    },
  };
}

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Authenticate user and issue access/refresh tokens
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 6
 *     responses:
 *       200:
 *         description: Authenticated successfully
 *       401:
 *         description: Invalid credentials
 */
authRouter.post("/login", authRateLimiter, async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email },
      include: { role: true, organization: true },
    });
    if (!user) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid email or password.", 401));
    }

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid email or password.", 401));
    }

    const response = buildAuthResponse(user);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        organizationId: user.organizationId,
        tokenHash: response.refreshTokenHash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    return res.json({
      token: response.token,
      refreshToken: response.refreshToken,
      user: response.user,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/register:
 *   post:
 *     tags: [Auth]
 *     summary: Register a user account
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, password]
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 minLength: 8
 *               role:
 *                 type: string
 *                 enum: [ADMIN, CEO, CFO, SALES_HEAD, OPERATIONS_HEAD, USER, MANAGER, SALES_USER]
 *               organizationId:
 *                 type: string
 *               designation:
 *                 type: string
 *               companyName:
 *                 type: string
 *               companyAbout:
 *                 type: string
 *               businessType:
 *                 type: string
 *     responses:
 *       201:
 *         description: User created
 *       409:
 *         description: Email already exists
 */
authRouter.post("/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);

    const existing = await prisma.user.findUnique({ where: { email: parsed.email } });
    if (existing) {
      return next(new AppError(ErrorCode.EMAIL_ALREADY_EXISTS, "A user with this email already exists.", 409));
    }

    const roleName = parsed.role ?? "USER";
    const roleRecord = await prisma.role.findUnique({ where: { name: roleName } });
    if (!roleRecord) {
      return next(new AppError(ErrorCode.INTERNAL_ERROR, "Role configuration error. Please contact support.", 500));
    }

    let organization = null;
    if (parsed.organizationId) {
      organization = await prisma.organization.findFirst({
        where: { id: parsed.organizationId, isActive: true },
      });
      if (!organization) {
        return next(new AppError(ErrorCode.ORGANIZATION_NOT_FOUND, "Organization not found or is inactive.", 404));
      }
    }

    const hash = await bcrypt.hash(parsed.password, 10);

    const user = await prisma.$transaction(async (transaction) => {
      const createdUser = await transaction.user.create({
        data: {
          email: parsed.email,
          name: parsed.name,
          password: hash,
          roleId: roleRecord.id,
          organizationId: organization?.id ?? null,
          designation: parsed.designation ?? null,
          companyName: parsed.companyName ?? null,
          companyAbout: parsed.companyAbout ?? null,
          businessType: parsed.businessType ?? null,
        },
        include: {
          role: true,
          organization: true,
        },
      });

      if (organization) {
        await transaction.organizationMembership.create({
          data: {
            organizationId: organization.id,
            userId: createdUser.id,
            roleId: roleRecord.id,
          },
        });
      }

      return createdUser;
    });

    const response = buildAuthResponse(user);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        organizationId: user.organizationId,
        tokenHash: response.refreshTokenHash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    return res.status(201).json({
      token: response.token,
      refreshToken: response.refreshToken,
      user: response.user,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/refresh:
 *   post:
 *     tags: [Auth]
 *     summary: Rotate refresh token and issue new access token
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [refreshToken]
 *             properties:
 *               refreshToken:
 *                 type: string
 *     responses:
 *       200:
 *         description: Token refreshed
 *       401:
 *         description: Invalid or expired refresh token
 */
authRouter.post("/refresh", authRateLimiter, async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const payload = verifyRefreshToken(refreshToken);

    if (payload.tokenType !== "refresh") {
      return next(new AppError(ErrorCode.INVALID_TOKEN, "Invalid token type. Refresh token required.", 401));
    }

    const existingToken = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: {
        user: {
          include: {
            role: true,
            organization: true,
          },
        },
      },
    });

    if (
      !existingToken ||
      existingToken.revokedAt ||
      existingToken.expiresAt.getTime() <= Date.now() ||
      existingToken.userId !== payload.userId
    ) {
      return next(new AppError(ErrorCode.INVALID_REFRESH_TOKEN, "Invalid or expired refresh token. Please log in again.", 401));
    }

    const response = buildAuthResponse(existingToken.user);

    await prisma.$transaction([
      prisma.refreshToken.update({
        where: { id: existingToken.id },
        data: { revokedAt: new Date() },
      }),
      prisma.refreshToken.create({
        data: {
          userId: existingToken.user.id,
          organizationId: existingToken.user.organizationId,
          tokenHash: response.refreshTokenHash,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      }),
    ]);

    return res.json({
      token: response.token,
      refreshToken: response.refreshToken,
      user: response.user,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: Revoke refresh token
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [refreshToken]
 *             properties:
 *               refreshToken:
 *                 type: string
 *     responses:
 *       200:
 *         description: Logged out
 */
authRouter.post("/logout", authRateLimiter, async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);

    await prisma.refreshToken.updateMany({
      where: {
        tokenHash: hashToken(refreshToken),
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: Get current authenticated user
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Current user profile
 *       401:
 *         description: Unauthorized
 */
authRouter.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      include: {
        role: true,
        organization: true,
        memberships: {
          where: { isActive: true },
          include: {
            organization: true,
            role: true,
          },
        },
      },
    });
    if (!user) {
      return next(new AppError(ErrorCode.USER_NOT_FOUND, "User not found.", 404));
    }
    return res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role.name,
      organizationId: user.organizationId,
      organizationName: user.organization?.name ?? null,
      memberships: user.memberships.map((membership) => ({
        id: membership.id,
        role: membership.role.name,
        organization: {
          id: membership.organization.id,
          name: membership.organization.name,
          slug: membership.organization.slug,
        },
      })),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
  } catch (err) {
    return next(err);
  }
});