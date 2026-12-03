import Redis from "ioredis";

const globalForRedis = globalThis as unknown as {
  redis: Redis | undefined;
};

function createRedis(): Redis {
  const client = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 3,
    lazyConnect: true,
    retryStrategy(times) {
      if (times > 5) return null; // stop retrying after 5 attempts
      return Math.min(times * 200, 2000);
    },
  });
  // Graceful fallback — if Redis is unavailable, functions return null/defaults.
  // Gắn 1 lần lúc tạo client: ở dev client được giữ qua globalThis khi module nạp lại (HMR) — gắn ở cấp module sẽ
  // cộng dồn listener mỗi lần nạp lại → MaxListenersExceededWarning "[Commander]".
  client.on("error", () => {
    // Silent — app works without Redis, just slower (no cache)
  });
  return client;
}

export const redis = globalForRedis.redis ?? createRedis();

if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis;
