import { redis } from "@/lib/redis";
import { countHit, type RateLimitStore } from "@/lib/rate-limit-core";

/**
 * Redis: INCR + TTL trong 1 MULTI; khoá chưa có hạn (TTL = -1: lượt đầu, hoặc lỡ mất hạn) → đặt hạn. Không dùng EXPIRE NX để chạy
 * được cả Redis cũ hơn 7 (rate-limit-core.ts).
 */
const redisStore: RateLimitStore = {
  async incrWithTtl(key, seconds) {
    const results = await redis.multi().incr(key).ttl(key).exec();
    const [incrErr, count] = results?.[0] ?? [new Error("redis multi rỗng"), null];
    if (incrErr || typeof count !== "number") throw incrErr ?? new Error("redis incr không trả số");
    const [ttlErr, ttl] = results?.[1] ?? [null, null];
    if (ttlErr || typeof ttl !== "number" || ttl < 0) await redis.expire(key, seconds);
    return count;
  },
};

/**
 * Redis-based rate limiter — works across PM2 cluster instances.
 * Graceful fallback: if Redis unavailable, always allows (fail-open).
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ success: boolean; remaining: number }> {
  return countHit(redisStore, key, limit, windowSeconds);
}

export async function rateLimitLogin(identifier: string) {
  return rateLimit(`ratelimit:login:${identifier}`, 5, 60); // 5 per minute
}

export async function rateLimitApi(identifier: string) {
  return rateLimit(`ratelimit:api:${identifier}`, 100, 60); // 100 per minute
}
