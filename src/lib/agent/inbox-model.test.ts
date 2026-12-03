import { test } from "node:test";
import assert from "node:assert/strict";
import { HISTORY_MESSAGES, pendingConversation } from "./inbox-model";

const BOT = "bot";
const now = new Date("2026-11-05T05:00:00Z");
const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
const msg = (id: string, authorId: string, minutesAgo: number, content = id) => ({ id, authorId, content, createdAt: at(minutesAgo) });

test("pendingConversation: tin của người sau lần trả lời cuối của bot là tin cần trả lời", () => {
  const messages = [msg("m1", "u1", 30), msg("b1", BOT, 29), msg("m2", "u1", 5), msg("m3", "u1", 4)];
  const conv = pendingConversation(messages, BOT, now);
  assert.deepEqual(conv?.pending.map((m) => m.id), ["m2", "m3"]);
  assert.deepEqual(conv?.history.map((m) => m.id), ["m1", "b1"]);
});

test("pendingConversation: bot đã trả lời sau cùng → không có gì cần trả lời", () => {
  assert.equal(pendingConversation([msg("m1", "u1", 10), msg("b1", BOT, 9)], BOT, now), null);
  assert.equal(pendingConversation([], BOT, now), null);
});

test("pendingConversation: bỏ tin quá cũ (máy tắt lâu) — không trả lời tin quá 6 giờ", () => {
  assert.equal(pendingConversation([msg("m1", "u1", 7 * 60)], BOT, now), null);
  const conv = pendingConversation([msg("m1", "u1", 7 * 60), msg("m2", "u1", 3)], BOT, now);
  assert.deepEqual(conv?.pending.map((m) => m.id), ["m2"]);
  assert.deepEqual(conv?.history.map((m) => m.id), ["m1"]);
});

test("pendingConversation: nhận cả thứ tự mới → cũ, lịch sử giữ tối đa HISTORY_MESSAGES tin", () => {
  const older = Array.from({ length: HISTORY_MESSAGES + 5 }, (_, i) => msg(`h${i}`, i % 2 ? BOT : "u1", 100 - i));
  const messages = [...older, msg("b-last", BOT, 50), msg("q", "u1", 1)].reverse();
  const conv = pendingConversation(messages, BOT, now);
  assert.deepEqual(conv?.pending.map((m) => m.id), ["q"]);
  assert.equal(conv?.history.length, HISTORY_MESSAGES);
  assert.equal(conv?.history.at(-1)?.id, "b-last");
});
