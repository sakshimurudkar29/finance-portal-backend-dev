import { NextFunction, Request, Response } from "express";
import { config } from "../shared/config";

const requests = new Map<string, { count: number; resetAt: number }>();

export function paymentRateLimiter(req: Request, res: Response, next: NextFunction) {
  const key = `${req.ip}:${req.path}`;
  const now = Date.now();
  const entry = requests.get(key);
  if (!entry || entry.resetAt <= now) {
    requests.set(key, { count: 1, resetAt: now + config.payments.rateLimitWindowMs });
    return next();
  }
  entry.count += 1;
  if (entry.count > config.payments.rateLimitMax) {
    res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
    return res.status(429).json({ success: false, message: "Too many payment requests. Please retry shortly." });
  }
  return next();
}
