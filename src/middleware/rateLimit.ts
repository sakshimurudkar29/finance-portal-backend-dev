import { NextFunction, Request, Response } from "express";

import { rateLimit } from "express-rate-limit";

// For the public demo we disable all rate limiting to avoid
// "Too many requests" errors for users behind shared IPs (e.g. offices, cafes, VPNs).
// If you want protection later, reintroduce express-rate-limit with a higher threshold.

function passThrough(_req: Request, _res: Response, next: NextFunction) {
  next();
}

export const apiRateLimiter = passThrough;

export const authRateLimiter = process.env.NODE_ENV === "test"
  ? passThrough
  : rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      limit: 20, // Limit each IP to 20 requests per windowMs
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: "RATE_LIMIT_EXCEEDED",
        message: "Too many authentication attempts, please try again after 15 minutes.",
      },
    });


