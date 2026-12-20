import { redis } from "@/lib/redis";
import { runAsSharedReader } from "@/lib/private-work";

/**
 * Cache with Redis — graceful fallback to no-cache if Redis unavailable.
 * Works with PM2 cluster mode (shared cache across instances).
 */
export async function cached<T>(
  key: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    const hit = await redis.get(key);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    // Redis unavailable — skip cache, query directly
  }

  // OGS-175: cache dùng chung giữa nhiều người → tính như "không ai", không bao giờ chứa việc Riêng tư.
  const data = await runAsSharedReader(fn);

  try {
    await redis.setex(key, ttlSeconds, JSON.stringify(data));
  } catch {
    // Redis unavailable — data still returned, just not cached
  }

  return data;
}

/**
 * Invalidate cache keys matching a prefix pattern.
 * Uses SCAN for safety (no KEYS in production).
 */
export async function invalidateCache(pattern: string) {
  try {
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", `${pattern}*`, "COUNT", 100);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch {
    // Redis unavailable — skip
  }
}

export async function clearCache() {
  try {
    await redis.flushdb();
  } catch {
    // Redis unavailable
  }
}
