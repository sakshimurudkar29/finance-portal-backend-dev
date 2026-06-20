import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { AppError } from "../shared/error";

export interface ClientAuthPayload {
  clientId: string;
  organizationId: string;
  tokenType: "client";
}

declare global {
  namespace Express {
    interface Request {
      client?: ClientAuthPayload;
    }
  }
}

const CLIENT_JWT_SECRET =
  process.env.CLIENT_PORTAL_JWT_SECRET ||
  process.env.JWT_SECRET ||
  "dev-client-portal-secret";

export function signClientToken(
  payload: Omit<ClientAuthPayload, "tokenType">,
): string {
  return jwt.sign({ ...payload, tokenType: "client" }, CLIENT_JWT_SECRET, {
    expiresIn: "8h",
  });
}

export function verifyClientToken(token: string): ClientAuthPayload {
  return jwt.verify(token, CLIENT_JWT_SECRET) as ClientAuthPayload;
}

export function requireClientAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return next(AppError.unauthorized("Client authentication required."));
  }

  try {
    const payload = verifyClientToken(authHeader.substring("Bearer ".length));

    if (payload.tokenType !== "client") {
      return next(AppError.unauthorized("Invalid client token."));
    }

    req.client = payload;
    return next();
  } catch {
    return next(AppError.unauthorized("Invalid or expired client token."));
  }
}
