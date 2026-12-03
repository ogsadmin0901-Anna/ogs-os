// Luật đếm lượt gọi (THUẦN, không import redis) — dùng ở src/lib/rate-limit.ts và test.
// Bài học 30/11: trước đây chỉ đặt hạn 60 s ở lượt gọi ĐẦU (INCR rồi EXPIRE khi =1). Lần đặt hạn đó hỏng một lần là khoá không
// bao giờ hết hạn → số đếm tăng mãi → bot Agent Sales Admin bị 429 suốt (hiện "Mất kết nối"). Giờ mỗi lượt đều đặt hạn nếu
// khoá đang chưa có hạn (xem TTL, = -1 thì EXPIRE), nên khoá lỡ mất hạn tự lành ở lượt sau.

export interface RateLimitStore {
  /** +1 cho `key` và đặt hạn `seconds` nếu khoá đang chưa có hạn; trả số đếm mới. */
  incrWithTtl(key: string, seconds: number): Promise<number>;
}

export interface RateLimitResult {
  success: boolean;
  remaining: number;
}

export async function countHit(store: RateLimitStore, key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  try {
    const current = await store.incrWithTtl(key, windowSeconds);
    if (current > limit) return { success: false, remaining: 0 };
    return { success: true, remaining: limit - current };
  } catch {
    // Kho (Redis) lỗi → cho qua (fail-open) như trước.
    return { success: true, remaining: limit };
  }
}
