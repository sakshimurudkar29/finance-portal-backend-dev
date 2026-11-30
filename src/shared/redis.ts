let RedisClass: any;
try {
  // eslint-disable-next-line
  RedisClass = require("ioredis");
} catch {
  RedisClass = class MockRedis {
    on() {
      return this;
    }
  };
}

import { logger } from "./logger";

export const redisClient = new RedisClass(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
  maxRetriesPerRequest: null,
  lazyConnect: true,
  retryStrategy(_times: any) {
    if (process.env.NODE_ENV === "test" || !process.env.REDIS_URL) {
      return null;
    }
    // Reconnect after 2 seconds
    return 2000;
  }
});

if (typeof redisClient.on === 'function') {
  redisClient.on('error', (err: any) => {
    logger.warn(`Redis connection failed, continuing without cache: ${err instanceof Error ? err.message : String(err)}`);
  });
}
