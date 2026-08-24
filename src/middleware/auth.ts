<<<<<<< HEAD
import { Request, Response, NextFunction } from "express";
import { createHash, randomUUID } from "crypto";
import * as jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma";
import { AppError, ErrorCode } from "../shared/error";
import { orgContextStorage } from "../lib/orgContext";

export interface AuthPayload {
  userId: string;
  role: string;
  organizationId: string | null;
  tokenType: "access" | "refresh";
  iat?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret";

export function signAccessToken(payload: Omit<AuthPayload, "tokenType">): string {
  return jwt.sign({ ...payload, tokenType: "access" }, JWT_SECRET, { expiresIn: "2h" });
}

export function signRefreshToken(
  payload: Omit<AuthPayload, "tokenType">
) {
  const token = jwt.sign(
    {
      ...payload,
      tokenType: "refresh",
      jti: randomUUID(),
    },
    JWT_REFRESH_SECRET,
    {
      expiresIn: "30d",
    }
  );

  return {
    token,
    hash: hashToken(token),
  };
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "8h" });
}

export function verifyAccessToken(token: string): AuthPayload {
  return jwt.verify(token, JWT_SECRET) as AuthPayload;
}

export function verifyRefreshToken(token: string): AuthPayload {
  return jwt.verify(token, JWT_REFRESH_SECRET) as AuthPayload;
}

export function verifyToken(token: string): AuthPayload {
  return verifyAccessToken(token);
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return next(
      new AppError(ErrorCode.UNAUTHORIZED, "Missing or malformed authorization header.", 401),
    );
  }

  const token = authHeader.substring("Bearer ".length);

  try {
    const payload = verifyAccessToken(token);

    if (payload.tokenType !== "access") {
      return next(
        new AppError(ErrorCode.INVALID_TOKEN, "Invalid token type. Access token required.", 401),
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { isActive: true, isSuspended: true, organizationId: true },
    });

    if (!user || !user.isActive || user.isSuspended) {
      return next(
        new AppError(
          ErrorCode.UNAUTHORIZED,
          "Account is inactive or suspended. Please contact support.",
          401,
        ),
      );
    }

    req.user = { ...payload, organizationId: user.organizationId };
    return next();
  } catch (err: unknown) {
    if (err instanceof jwt.TokenExpiredError) {
      return next(
        new AppError(ErrorCode.TOKEN_EXPIRED, "Your session has expired. Please log in again.", 401),
      );
    }
    return next(
      new AppError(ErrorCode.INVALID_TOKEN, "Invalid or malformed token.", 401),
    );
  }
}

export async function requireOrganization(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(new AppError(ErrorCode.UNAUTHORIZED, "Authentication required.", 401));
  }
  if (!req.user.organizationId) {
    try {
      const { prisma } = await import("../lib/prisma");
      const defaultOrg = await prisma.organization.findFirst({
        where: { slug: "zyoris" },
      }) || await prisma.organization.findFirst();
      if (defaultOrg) {
        req.user.organizationId = defaultOrg.id;
        return orgContextStorage.run({ organizationId: defaultOrg.id }, () => next());
      }
    } catch (e) {
      // ignore and fall through to error
    }
    return next(
      new AppError(
        ErrorCode.ORGANIZATION_REQUIRED,
        "This action requires an organisation context.",
        403,
      ),
    );
  }
  return orgContextStorage.run({ organizationId: req.user.organizationId }, () => next());
}

export function requireRole(roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(ErrorCode.UNAUTHORIZED, "Authentication required.", 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(
          ErrorCode.INSUFFICIENT_ROLE,
          "You do not have the required role to perform this action.",
          403,
        ),
      );
    }
    return next();
  };
}
=======
import { Request, Response, NextFunction } from "express";
import { createHash, randomUUID } from "crypto";
import * as jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma";
import { AppError, ErrorCode } from "../shared/error";
import { orgContextStorage } from "../lib/orgContext";

export interface AuthPayload {
  userId: string;
  role: string;
  organizationId: string | null;
  tokenType: "access" | "refresh";
  iat?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret";

export function signAccessToken(payload: Omit<AuthPayload, "tokenType">): string {
  return jwt.sign({ ...payload, tokenType: "access" }, JWT_SECRET, { expiresIn: "2h" });
}

export function signRefreshToken(
  payload: Omit<AuthPayload, "tokenType">
) {
  const token = jwt.sign(
    {
      ...payload,
      tokenType: "refresh",
      jti: randomUUID(),
    },
    JWT_REFRESH_SECRET,
    {
      expiresIn: "30d",
    }
  );

  return {
    token,
    hash: hashToken(token),
  };
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "8h" });
}

export function verifyAccessToken(token: string): AuthPayload {
  return jwt.verify(token, JWT_SECRET) as AuthPayload;
}

export function verifyRefreshToken(token: string): AuthPayload {
  return jwt.verify(token, JWT_REFRESH_SECRET) as AuthPayload;
}

export function verifyToken(token: string): AuthPayload {
  return verifyAccessToken(token);
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return next(
      new AppError(ErrorCode.UNAUTHORIZED, "Missing or malformed authorization header.", 401),
    );
  }

  const token = authHeader.substring("Bearer ".length);

  try {
    const payload = verifyAccessToken(token);

    if (payload.tokenType !== "access") {
      return next(
        new AppError(ErrorCode.INVALID_TOKEN, "Invalid token type. Access token required.", 401),
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { isActive: true, isSuspended: true, organizationId: true },
    });

    if (!user || !user.isActive || user.isSuspended) {
      return next(
        new AppError(
          ErrorCode.UNAUTHORIZED,
          "Account is inactive or suspended. Please contact support.",
          401,
        ),
      );
    }

    req.user = { ...payload, organizationId: user.organizationId };
    return next();
  } catch (err: unknown) {
    if (err instanceof jwt.TokenExpiredError) {
      return next(
        new AppError(ErrorCode.TOKEN_EXPIRED, "Your session has expired. Please log in again.", 401),
      );
    }
    return next(
      new AppError(ErrorCode.INVALID_TOKEN, "Invalid or malformed token.", 401),
    );
  }
}

export async function requireOrganization(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(new AppError(ErrorCode.UNAUTHORIZED, "Authentication required.", 401));
  }
  if (!req.user.organizationId) {
    try {
      const { prisma } = await import("../lib/prisma");
      const defaultOrg = await prisma.organization.findFirst({
        where: { slug: "zyoris" },
      }) || await prisma.organization.findFirst();
      if (defaultOrg) {
        req.user.organizationId = defaultOrg.id;
        return orgContextStorage.run({ organizationId: defaultOrg.id }, () => next());
      }
    } catch (e) {
      // ignore and fall through to error
    }
    return next(
      new AppError(
        ErrorCode.ORGANIZATION_REQUIRED,
        "This action requires an organisation context.",
        403,
      ),
    );
  }
  return orgContextStorage.run({ organizationId: req.user.organizationId }, () => next());
}

export function requireRole(roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(ErrorCode.UNAUTHORIZED, "Authentication required.", 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(
          ErrorCode.INSUFFICIENT_ROLE,
          "You do not have the required role to perform this action.",
          403,
        ),
      );
    }
    return next();
  };
}
>>>>>>> ba2fe54 (add Integration domain schema foundation)
