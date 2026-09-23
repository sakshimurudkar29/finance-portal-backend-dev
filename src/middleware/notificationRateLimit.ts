import { Request, Response, NextFunction } from "express";
import { AppError } from "../shared/error";

interface RateLimitStoreEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitStoreEntry>();

/**
 * Creates an in-memory sliding-window rate limiter middleware
 * @param windowMs Time window in milliseconds
 * @param max Maximum requests allowed within windowMs
 * @param prefix Prefix key for isolation
 */
export function createNotificationRateLimiter(options: {
  windowMs: number;
  max: number;
  prefix?: string;
}) {
  const { windowMs, max, prefix = "notif_rl" } = options;

  return (req: Request, res: Response, next: NextFunction) => {
    // Skip in test environment if explicit flag set
    if (process.env.NODE_ENV === "test" && process.env.DISABLE_RATE_LIMITS === "true") {
      return next();
    }

    const userId = (req as any).user?.userId || (req as any).user?.id;
    const orgId = (req as any).user?.organizationId;
    const ip = req.ip || req.socket.remoteAddress || "unknown";

    // Key on user or org if authenticated, else IP
    const identifier = userId ? `usr_${userId}` : orgId ? `org_${orgId}` : `ip_${ip}`;
    const key = `${prefix}:${identifier}`;

    const now = Date.now();
    const entry = rateLimitStore.get(key);

    if (!entry || entry.resetAt <= now) {
      rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
      res.setHeader("X-RateLimit-Limit", max);
      res.setHeader("X-RateLimit-Remaining", max - 1);
      res.setHeader("X-RateLimit-Reset", Math.ceil((now + windowMs) / 1000));
      return next();
    }

    if (entry.count >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", retryAfterSeconds);
      res.setHeader("X-RateLimit-Limit", max);
      res.setHeader("X-RateLimit-Remaining", 0);
      res.setHeader("X-RateLimit-Reset", Math.ceil(entry.resetAt / 1000));

      return next(AppError.rateLimitExceeded(retryAfterSeconds));
    }

    entry.count++;
    res.setHeader("X-RateLimit-Limit", max);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, max - entry.count));
    res.setHeader("X-RateLimit-Reset", Math.ceil(entry.resetAt / 1000));

    return next();
  };
}

/** Rate limiter for domain event ingestion: 180 requests per minute */
export const eventIngestionRateLimiter = createNotificationRateLimiter({
  windowMs: 60 * 1000,
  max: 180,
  prefix: "notif_event",
});

/** Rate limiter for direct notification creation: 60 requests per minute */
export const notificationCreationRateLimiter = createNotificationRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  prefix: "notif_create",
});
