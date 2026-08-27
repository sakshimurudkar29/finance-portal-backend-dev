import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { AppError } from "../shared/error";
import { logger } from "../shared/logger";

/**
 * Factory middleware for webhook authentication via a static secret header.
 *
 * Each integration specifies:
 *   - `headerName`:  The HTTP header carrying the secret (e.g. "x-99acres-secret")
 *   - `secretValue`: The expected secret, sourced from config (NEVER hardcoded)
 *   - `integration`: Human-readable integration name for error messages & logs
 *
 * Uses constant-time comparison to prevent timing attacks.
 */
export function requireIntegrationAuth(opts: {
  headerName: string;
  secretValue: string;
  integration: string;
}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const provided = req.headers[opts.headerName.toLowerCase()];

    if (!provided || typeof provided !== "string") {
      logger.warn(
        { integration: opts.integration, ip: req.ip, path: req.path },
        "Integration webhook rejected: missing auth header",
      );
      return next(AppError.integrationAuthFailed(opts.integration));
    }

    if (!opts.secretValue || opts.secretValue.length === 0) {
      logger.error(
        { integration: opts.integration },
        "Integration webhook secret is not configured on the server",
      );
      return next(AppError.integrationDisabled(opts.integration));
    }

    // Constant-time comparison to prevent timing side-channel attacks
    const expected = Buffer.from(opts.secretValue, "utf8");
    const received = Buffer.from(provided, "utf8");

    if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
      logger.warn(
        { integration: opts.integration, ip: req.ip, path: req.path },
        "Integration webhook rejected: invalid secret",
      );
      return next(AppError.integrationAuthFailed(opts.integration));
    }

    logger.debug({ integration: opts.integration }, "Integration webhook authenticated");
    return next();
  };
}
