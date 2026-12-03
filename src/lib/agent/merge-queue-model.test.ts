import { test } from "node:test";
import assert from "node:assert/strict";
import { busyView, MERGE_LEASE_TTL_SEC, parseMergeLeaseBody, reposOutsideTask } from "./merge-queue-model";

test("lượt gộp: repo viết thường, bỏ trùng, xếp thứ tự (các bot xin cùng thứ tự → không kẹt chéo); mã việc chuẩn hoá", () => {
  const input = parseMergeLeaseBody({ repos: ["Arena-Billiard/arena-qms", "arena-billiard/Arena-OS-App", "arena-billiard/arena-qms"], code: "exc-12", ttlSec: 900 }, { withTtl: true });
  assert.deepEqual(input, { repos: ["arena-billiard/arena-os-app", "arena-billiard/arena-qms"], code: "EXC-12", ttlSec: 900 });
});

test("lượt gộp: thời hạn giữ bị kẹp trong khoảng cho phép; thiếu → mặc định (bot chết thì repo tự mở lại)", () => {
  assert.equal(parseMergeLeaseBody({ repos: ["a/b"], code: "X-1", ttlSec: 5 }, { withTtl: true }).ttlSec, MERGE_LEASE_TTL_SEC.min);
  assert.equal(parseMergeLeaseBody({ repos: ["a/b"], code: "X-1", ttlSec: 999_999 }, { withTtl: true }).ttlSec, MERGE_LEASE_TTL_SEC.max);
  assert.equal(parseMergeLeaseBody({ repos: ["a/b"], code: "X-1" }, { withTtl: true }).ttlSec, MERGE_LEASE_TTL_SEC.fallback);
  assert.equal(parseMergeLeaseBody({ repos: ["a/b"], code: "X-1", ttlSec: "abc" }, { withTtl: true }).ttlSec, MERGE_LEASE_TTL_SEC.fallback);
  assert.ok(MERGE_LEASE_TTL_SEC.max <= 3_600, "giữ tối đa 1 giờ — bot chết không chặn repo lâu");
});

test("lượt gộp: dữ liệu sai → lỗi rõ (không đoán)", () => {
  const bad: Record<string, unknown>[] = [
    { repos: [], code: "X-1" },
    { repos: "a/b", code: "X-1" },
    { repos: ["a/b/c"], code: "X-1" },
    { repos: ["../etc"], code: "X-1" },
    { repos: ["a b/c"], code: "X-1" },
    { repos: [`a/${"x".repeat(200)}`], code: "X-1" },
    { repos: Array.from({ length: 11 }, (_, i) => `a/r${i}`), code: "X-1" },
    { repos: ["a/b"], code: "khong-phai-ma" },
    { repos: ["a/b"] },
  ];
  for (const body of bad) assert.throws(() => parseMergeLeaseBody(body, { withTtl: true }), /repo|mã việc|Mã/i, JSON.stringify(body));
});

test("lượt gộp đang bận: báo việc đang giữ + còn bao lâu (chữ cho nhật ký bot)", () => {
  const now = new Date("2026-11-21T08:00:00Z");
  const view = busyView({ repo: "a/b", holderCode: "EXC-7", expiresAt: new Date("2026-11-21T08:05:30Z") }, "Agent Dev 2", now);
  assert.deepEqual(view, { held: false, repo: "a/b", holder: { code: "EXC-7", name: "Agent Dev 2", expiresAt: "2026-11-21T08:05:30.000Z", secondsLeft: 330 } });
  // Hết hạn đúng lúc đọc (giữa 2 câu lệnh) → 0, không âm.
  assert.equal(busyView({ repo: "a/b", holderCode: "EXC-7", expiresAt: new Date("2026-11-21T07:59:00Z") }, null, now).holder.secondsLeft, 0);
});

test("lượt gộp chỉ cho repo của chính việc (không khoá nhầm repo khác); việc chưa khai repo → không chặn", () => {
  assert.deepEqual(reposOutsideTask(["arena-billiard/arena-qms"], ["Arena-Billiard/arena-qms", "Arena-Billiard/arena-os-app"]), []);
  assert.deepEqual(reposOutsideTask(["arena-billiard/arena-qms", "a/khac"], ["Arena-Billiard/arena-qms"]), ["a/khac"]);
  assert.deepEqual(reposOutsideTask(["a/b"], []), []);
});
