import { test } from "node:test";
import assert from "node:assert/strict";
import { countHit, type RateLimitStore } from "./rate-limit-core";

/** Redis giả: đếm + TTL (giây), tua thời gian bằng tick(). Hỗ trợ EXPIRE … NX như Redis 7. */
function fakeStore() {
  const values = new Map<string, number>();
  const ttls = new Map<string, number>();
  const store: RateLimitStore = {
    async incrWithTtl(key, seconds) {
      const next = (values.get(key) ?? 0) + 1;
      values.set(key, next);
      if (!ttls.has(key)) ttls.set(key, seconds);
      return next;
    },
  };
  return {
    store,
    values,
    ttls,
    tick(seconds: number) {
      for (const [key, ttl] of ttls) {
        if (ttl - seconds <= 0) {
          ttls.delete(key);
          values.delete(key);
        } else ttls.set(key, ttl - seconds);
      }
    },
  };
}

test("countHit: dưới giới hạn thì cho qua, vượt thì chặn", async () => {
  const f = fakeStore();
  for (let i = 1; i <= 3; i++) assert.deepEqual(await countHit(f.store, "k", 3, 60), { success: true, remaining: 3 - i });
  assert.deepEqual(await countHit(f.store, "k", 3, 60), { success: false, remaining: 0 });
});

test("countHit: hết cửa sổ thì đếm lại từ đầu", async () => {
  const f = fakeStore();
  for (let i = 0; i < 4; i++) await countHit(f.store, "k", 3, 60);
  f.tick(61);
  assert.equal((await countHit(f.store, "k", 3, 60)).success, true);
});

test("countHit: bộ đếm bị mất hạn (TTL) — lần gọi sau đặt lại hạn, không kẹt mãi (Agent Sales Admin 30/11)", async () => {
  const f = fakeStore();
  // Tình huống thật: khoá có số đếm lớn nhưng không có hạn (lần đặt hạn đầu bị lỗi / Redis khởi động lại).
  f.values.set("k", 13_984);
  assert.equal((await countHit(f.store, "k", 120, 60)).success, false);
  assert.equal(f.ttls.get("k"), 60, "phải đặt lại hạn cho khoá đang không có hạn");
  f.tick(61);
  assert.equal((await countHit(f.store, "k", 120, 60)).success, true);
});

test("countHit: kho lỗi → cho qua (fail-open như trước)", async () => {
  const broken: RateLimitStore = { incrWithTtl: async () => { throw new Error("down"); } };
  assert.deepEqual(await countHit(broken, "k", 5, 60), { success: true, remaining: 5 });
});
