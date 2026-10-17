import { Router } from "express";
import { randomInt } from "crypto";
import * as bcrypt from "bcryptjs";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { uploadFileToS3 } from "../lib/s3";
import {
  hashToken,
  requireAuth,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../middleware/auth";
import { authRateLimiter } from "../middleware/rateLimit";
import { AppError, ErrorCode } from "../shared/error";
import { getUserPermissions } from "../services/rbac/requirePermission.service";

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
  avatarUrl?: string | null;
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
      avatarUrl: user.avatarUrl ?? null,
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

    // Mitigate timing attacks by always performing a bcrypt comparison
    const hashToCompare = user ? user.password : "$2a$10$iVpp59LYOSyTVpvehkqQSuCjMXAg5xJYZXpYBHL65PZVSJZgWQgA2";
    const isPasswordValid = await bcrypt.compare(password, hashToCompare);

    if (!user || !isPasswordValid) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid email or password.", 401));
    }

    if (!user.isActive || user.isSuspended) {
      return next(new AppError(ErrorCode.UNAUTHORIZED, "Account is disabled or suspended.", 403));
    }

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid email or password.", 401));
    }

    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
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

    res.cookie("accessToken", response.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 2 * 60 * 60 * 1000,
    });
    res.cookie("refreshToken", response.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/auth/refresh",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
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
 *     summary: Register a user account in Zyoris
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
 *               designation:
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

    res.cookie("accessToken", response.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 2 * 60 * 60 * 1000,
    });
    res.cookie("refreshToken", response.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/auth/refresh",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    return res.status(201).json({
      success: true,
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

    res.cookie("accessToken", response.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 2 * 60 * 60 * 1000,
    });
    res.cookie("refreshToken", response.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/auth/refresh",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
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

    res.clearCookie("accessToken");
    res.clearCookie("refreshToken", { path: "/auth/refresh" });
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
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [id, email, name, role, organizationId, permissions]
 *               properties:
 *                 id:
 *                   type: string
 *                 email:
 *                   type: string
 *                   format: email
 *                 name:
 *                   type: string
 *                 role:
 *                   type: string
 *                 organizationId:
 *                   type: string
 *                   nullable: true
 *                 permissions:
 *                   type: array
 *                   description: Permissions assigned through the user's active role in the current organization.
 *                   items:
 *                     type: string
 *                   example: [dashboard.view, crm.view, knowledge.view]
 *       401:
 *         description: Unauthorized
 */
authRouter.get("/me", requireAuth, async (req, res, next) => {
  try {
    const [user, permissions] = await Promise.all([
      prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true,
        email: true,
        name: true,
        organizationId: true,
        avatarUrl: true,
        createdAt: true,
        updatedAt: true,
        role: {
          select: {
            name: true,
          },
        },
        organization: {
          select: {
            name: true,
            slug: true,
          },
        },
        memberships: {
          where: { isActive: true },
          select: {
            id: true,
            organization: {
              select: {
                id: true,
                name: true,
                slug: true,
              },
            },
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
      }),
      req.user!.organizationId
        ? getUserPermissions(req.user!.userId, req.user!.organizationId)
        : Promise.resolve([]),
    ]);
    if (!user) {
      return next(new AppError(ErrorCode.USER_NOT_FOUND, "User not found.", 404));
    }
    return res.json({
      success: true,
      data: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role.name,
        organizationId: user.organizationId,
        avatarUrl: user.avatarUrl ?? null,
        organizationName: user.organization?.name ?? null,
        permissions,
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
      }
    });
  } catch (err) {
    return next(err);
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8),
  confirmNewPassword: z.string().min(8),
});

const accountDeleteSchema = z.object({
  currentPassword: z.string().min(6),
  confirmation: z.literal("DELETE"),
});

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (
    _req: Express.Request,
    file: Express.Multer.File,
    cb: (error: Error | null, acceptFile?: boolean) => void
  ) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
      return;
    }
    cb(AppError.badRequest("Only image files are allowed for avatar upload."));
  },
});

/**
 * @openapi
 * /auth/me/password:
 *   patch:
 *     tags: [Auth]
 *     summary: Change the authenticated user's password
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, newPassword, confirmNewPassword]
 *             properties:
 *               currentPassword:
 *                 type: string
 *               newPassword:
 *                 type: string
 *               confirmNewPassword:
 *                 type: string
 *     responses:
 *       200:
 *         description: Password updated successfully
 *       400:
 *         description: Invalid request body or passwords do not match
 *       401:
 *         description: Unauthorized
 */
authRouter.patch("/me/password", requireAuth, async (req, res, next) => {
  try {
    const input = changePasswordSchema.parse(req.body);

    if (input.newPassword !== input.confirmNewPassword) {
      return next(new AppError(ErrorCode.BAD_REQUEST, "New password and confirmation do not match.", 400));
    }

    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } });
    if (!user) {
      return next(new AppError(ErrorCode.USER_NOT_FOUND, "User not found.", 404));
    }

    const isCurrentValid = await bcrypt.compare(input.currentPassword, user.password);
    if (!isCurrentValid) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Current password is incorrect.", 401));
    }

    if (input.newPassword === input.currentPassword) {
      return next(new AppError(ErrorCode.BAD_REQUEST, "New password must be different from the current password.", 400));
    }

    const hashed = await bcrypt.hash(input.newPassword, 10);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { password: hashed } }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return res.json({ success: true, message: "Password updated successfully." });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/me:
 *   delete:
 *     tags: [Auth]
 *     summary: Deactivate and anonymize the authenticated user's account
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, confirmation]
 *             properties:
 *               currentPassword:
 *                 type: string
 *               confirmation:
 *                 type: string
 *                 enum: [DELETE]
 *     responses:
 *       200:
 *         description: Account deactivated and anonymized successfully
 *       400:
 *         description: Invalid request body or confirmation missing
 *       401:
 *         description: Unauthorized
 */
authRouter.delete("/me", requireAuth, async (req, res, next) => {
  try {
    const input = accountDeleteSchema.parse(req.body);
    const userId = req.user!.userId;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return next(new AppError(ErrorCode.USER_NOT_FOUND, "User not found.", 404));
    }

    const isCurrentValid = await bcrypt.compare(input.currentPassword, user.password);
    if (!isCurrentValid) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Current password is incorrect.", 401));
    }

    const deletedEmail = `deleted+${userId}@deleted.zyoris.local`;
    const deletedPassword = await bcrypt.hash(`${Date.now()}:${userId}`, 10);

    await prisma.$transaction([
      prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: userId },
        data: {
          isActive: false,
          isSuspended: true,
          email: deletedEmail,
          name: "Deleted User",
          password: deletedPassword,
        },
      }),
    ]);

    return res.json({ success: true, message: "Account deleted successfully." });
  } catch (err) {
    return next(err);
  }
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.string().email().optional(),
  avatarUrl: z.string().url().optional(),
  designation: z.string().trim().min(1).max(100).nullable().optional(),
});

/**
 * @openapi
 * /auth/me:
 *   patch:
 *     tags: [Auth]
 *     summary: Update current authenticated user's profile
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *               avatarUrl:
 *                 type: string
 *                 format: uri
 *               designation:
 *                 type: string
 *                 nullable: true
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *               avatar:
 *                 type: string
 *                 format: binary
 *               avatarUrl:
 *                 type: string
 *                 format: uri
 *               designation:
 *                 type: string
 *                 nullable: true
 *     responses:
 *       200:
 *         description: Profile updated successfully
 *       400:
 *         description: Invalid request body
 *       401:
 *         description: Unauthorized
 */
authRouter.patch("/me", requireAuth, avatarUpload.single("avatar"), async (req, res, next) => {
  try {
    const input = updateProfileSchema.parse(req.body);
    const avatarFile = req.file;

    if (!avatarFile && Object.keys(input).length === 0) {
      return next(new AppError(ErrorCode.BAD_REQUEST, "At least one profile field is required.", 400));
    }

    if (input.email) {
      const existingEmail = await prisma.user.findUnique({ where: { email: input.email } });
      if (existingEmail && existingEmail.id !== req.user!.userId) {
        return next(new AppError(ErrorCode.EMAIL_ALREADY_EXISTS, "A user with this email already exists.", 409));
      }
    }

    const organizationId = req.user!.organizationId ?? req.user!.userId;
    const updateData: Record<string, unknown> = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      ...(input.designation !== undefined ? { designation: input.designation } : {}),
    };

    if (avatarFile) {
      const { s3Url } = await uploadFileToS3(
        avatarFile.buffer,
        avatarFile.originalname,
        avatarFile.mimetype,
        organizationId,
      );
      updateData.avatarUrl = s3Url;
    }

    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data: updateData,
      select: {
        id: true,
        email: true,
        name: true,
        organizationId: true,
        avatarUrl: true,
        createdAt: true,
        updatedAt: true,
        role: {
          select: {
            name: true,
          },
        },
        organization: {
          select: {
            name: true,
            slug: true,
          },
        },
        memberships: {
          where: { isActive: true },
          select: {
            id: true,
            organization: {
              select: {
                id: true,
                name: true,
                slug: true,
              },
            },
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    return res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role.name,
      organizationId: user.organizationId,
      avatarUrl: user.avatarUrl ?? null,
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

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  email: z.string().email(),
  otp: z.string().length(6),
  newPassword: z.string().min(8),
});

const verifyEmailSchema = z.object({
  email: z.string().email(),
  otp: z.string().length(6),
});

const resendVerificationSchema = z.object({
  email: z.string().email(),
});

/**
 * @openapi
 * /auth/forgot-password:
 *   post:
 *     tags: [Auth]
 *     summary: Request password recovery OTP
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: OTP sent successfully (generic response)
 *       400:
 *         description: Validation error
 *       429:
 *         description: Too many requests
 */
authRouter.post("/forgot-password", authRateLimiter, async (req, res, next) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);
    
    const successMessage = "If an account exists with that email, we have sent a password reset OTP.";

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.json({ success: true, message: successMessage });
    }

    const recentOtp = await prisma.otpToken.findFirst({
      where: {
        userId: user.id,
        type: "PASSWORD_RESET",
        createdAt: { gte: new Date(Date.now() - 60 * 1000) }
      }
    });

    if (recentOtp) {
      return res.json({ success: true, message: successMessage });
      return next(new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Please wait before requesting another OTP.", 429, { retryAfter: 60 }));
    }

    const { randomInt } = require("crypto");
    const otp = randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);

    await prisma.otpToken.deleteMany({
      where: { userId: user.id, type: "PASSWORD_RESET" }
    });

    await prisma.otpToken.create({
      data: {
        userId: user.id,
        type: "PASSWORD_RESET",
        tokenHash: otpHash,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      }
    });

    console.log(`\n\n[DEV-ONLY] OTP for ${email}: ${otp}\n\n`);

    return res.json({ success: true, message: successMessage });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/reset-password:
 *   post:
 *     tags: [Auth]
 *     summary: Reset password using OTP
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, otp, newPassword]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               otp:
 *                 type: string
 *                 example: "123456"
 *               newPassword:
 *                 type: string
 *                 minLength: 8
 *     responses:
 *       200:
 *         description: Password reset successfully
 *       400:
 *         description: Invalid OTP or expired
 *       404:
 *         description: User not found
 */
authRouter.post("/reset-password", authRateLimiter, async (req, res, next) => {
  try {
    const { email, otp, newPassword } = resetPasswordSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid request.", 400));
    }

    const otpRecord = await prisma.otpToken.findFirst({
      where: { userId: user.id, type: "PASSWORD_RESET" }
    });

    if (!otpRecord) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid or expired OTP.", 400));
    }

    if (otpRecord.expiresAt < new Date()) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "OTP has expired.", 400));
    }

    if (otpRecord.attempts >= 3) {
      await prisma.otpToken.delete({ where: { id: otpRecord.id } });
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Too many failed attempts. Please request a new OTP.", 400));
    }

    const isMatch = await bcrypt.compare(otp, otpRecord.tokenHash);
    if (!isMatch) {
      await prisma.otpToken.update({
        where: { id: otpRecord.id },
        data: { attempts: otpRecord.attempts + 1 }
      });
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid OTP.", 400));
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { password: hashedNewPassword }
      }),
      prisma.otpToken.delete({ where: { id: otpRecord.id } }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    ]);

    return res.json({ success: true, message: "Password has been successfully reset." });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/verify-email:
 *   post:
 *     tags: [Auth]
 *     summary: Verify email using OTP
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, otp]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               otp:
 *                 type: string
 *                 example: "123456"
 *     responses:
 *       200:
 *         description: Email verified successfully
 *       400:
 *         description: Invalid OTP or expired
 */
authRouter.post("/verify-email", authRateLimiter, async (req, res, next) => {
  try {
    const { email, otp } = verifyEmailSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid request.", 400));
    }

    const otpRecord = await prisma.otpToken.findFirst({
      where: { userId: user.id, type: "EMAIL_VERIFY" }
    });

    if (!otpRecord) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid or expired OTP.", 400));
    }

    if (otpRecord.expiresAt < new Date()) {
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "OTP has expired.", 400));
    }

    if (otpRecord.attempts >= 3) {
      await prisma.otpToken.delete({ where: { id: otpRecord.id } });
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Too many failed attempts. Please request a new OTP.", 400));
    }

    const isMatch = await bcrypt.compare(otp, otpRecord.tokenHash);
    if (!isMatch) {
      await prisma.otpToken.update({
        where: { id: otpRecord.id },
        data: { attempts: otpRecord.attempts + 1 }
      });
      return next(new AppError(ErrorCode.INVALID_CREDENTIALS, "Invalid OTP.", 400));
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { isEmailVerified: true },
      }),
      prisma.otpToken.delete({ where: { id: otpRecord.id } }),
    ]);
    
    return res.json({ success: true, message: "Email successfully verified." });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /auth/resend-verification:
 *   post:
 *     tags: [Auth]
 *     summary: Resend email verification OTP
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Verification OTP sent successfully
 *       400:
 *         description: User does not exist, email already verified, or validation error
 *       429:
 *         description: Rate limit exceeded or cooldown active
 */
authRouter.post("/resend-verification", authRateLimiter, async (req, res, next) => {
  try {
    const { email } = resendVerificationSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return next(new AppError(ErrorCode.BAD_REQUEST, "User does not exist.", 400));
    }

    if (user.isEmailVerified) {
      return next(new AppError(ErrorCode.BAD_REQUEST, "Email is already verified.", 400));
    }

    const recentOtp = await prisma.otpToken.findFirst({
      where: {
        userId: user.id,
        type: "EMAIL_VERIFY",
        createdAt: { gte: new Date(Date.now() - 60 * 1000) },
      },
    });

    if (recentOtp) {
      return next(
        new AppError(
          ErrorCode.RATE_LIMIT_EXCEEDED,
          "Please wait before requesting another OTP.",
          429,
          { retryAfter: 60 }
        )
      );
    }

    const otp = randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);

    await prisma.otpToken.deleteMany({
      where: { userId: user.id, type: "EMAIL_VERIFY" },
    });

    await prisma.otpToken.create({
      data: {
        userId: user.id,
        type: "EMAIL_VERIFY",
        tokenHash: otpHash,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });

    console.log(`\n\n[DEV-ONLY] OTP for ${email}: ${otp}\n\n`);

    return res.json({ success: true, message: "Verification OTP sent successfully." });
  } catch (err) {
    return next(err);
  }
});

