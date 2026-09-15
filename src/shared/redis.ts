import Redis from "ioredis";
import { logger } from "./logger";

export const redisClient = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
  maxRetriesPerRequest: null,
  retryStrategy(times) {
    // Reconnect after 2 seconds
    return 2000;
  }
});

redisClient.on('error', (err) => {
  console.warn(`Redis connection failed, continuing without cache: ${err instanceof Error ? err.message : String(err)}`);
  logger.warn(`Redis connection failed, continuing without cache: ${err instanceof Error ? err.message : String(err)}`);
});
