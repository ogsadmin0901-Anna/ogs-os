import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUP_HISTORY_MESSAGES, GROUP_THREADS_LIMIT, oldestThreadsFirst, pendingThread } from "./group-inbox-model";

const BOT = "bot";
const now = new Date("2026-11-13T05:00:00Z");
const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
const msg = (id: string, authorId: string, minutesAgo: number, content = id) => ({ id, authorId, content, createdAt: at(minutesAgo) });

test("pendingThread: câu hỏi mới chưa ai trả lời → tin gốc là tin chờ", () => {
  const thread = pendingThread(msg("r", "u1", 5), [], BOT, null, now);
  assert.deepEqual(thread?.pending.map((m) => m.id), ["r"]);
  assert.deepEqual(thread?.history, []);
});

test("pendingThread: tin của người sau lần trả lời cuối của bot là tin chờ, phần trước là lịch sử", () => {
  const replies = [msg("b1", BOT, 20), msg("a2", "u2", 10), msg("a1", "u1", 25), msg("a3", "u1", 9)];
  const thread = pendingThread(msg("r", "u1", 30), replies, BOT, null, now);
  assert.deepEqual(thread?.pending.map((m) => m.id), ["a2", "a3"]);
  assert.deepEqual(thread?.history.map((m) => m.id), ["r", "a1", "b1"]);
});

test("pendingThread: bot trả lời sau cùng → không còn gì chờ", () => {
  assert.equal(pendingThread(msg("r", "u1", 30), [msg("b1", BOT, 20)], BOT, null, now), null);
});

test("pendingThread: đã bỏ qua chuỗi → chỉ tin viết sau lúc bỏ qua mới là tin chờ", () => {
  assert.equal(pendingThread(msg("r", "u1", 30), [msg("a1", "u2", 20)], BOT, at(15), now), null);
  const thread = pendingThread(msg("r", "u1", 30), [msg("a1", "u2", 20), msg("a2", "u1", 3)], BOT, at(15), now);
  assert.deepEqual(thread?.pending.map((m) => m.id), ["a2"]);
  assert.deepEqual(thread?.history.map((m) => m.id), ["r", "a1"]);
});

test("pendingThread: mốc = cái muộn hơn giữa tin cuối của bot và lúc bỏ qua", () => {
  // Bỏ qua cũ hơn tin của bot → tính từ tin của bot.
  const thread = pendingThread(msg("r", "u1", 30), [msg("b1", BOT, 10), msg("a1", "u1", 5)], BOT, at(25), now);
  assert.deepEqual(thread?.pending.map((m) => m.id), ["a1"]);
  // Bỏ qua mới hơn tin của bot → tin trước lúc bỏ qua không còn chờ.
  assert.equal(pendingThread(msg("r", "u1", 30), [msg("b1", BOT, 10), msg("a1", "u1", 5)], BOT, at(2), now), null);
});

test("pendingThread: tin gốc quá 24 giờ → bỏ cả chuỗi, dù có trả lời mới", () => {
  assert.equal(pendingThread(msg("r", "u1", 25 * 60), [msg("a1", "u1", 1)], BOT, null, now), null);
  assert.ok(pendingThread(msg("r", "u1", 23 * 60), [], BOT, null, now));
});

test("pendingThread: lịch sử giữ tối đa GROUP_HISTORY_MESSAGES tin ngay trước tin chờ", () => {
  const replies = Array.from({ length: GROUP_HISTORY_MESSAGES + 5 }, (_, i) => msg(`h${i}`, i % 2 ? BOT : "u1", 200 - i));
  const thread = pendingThread(msg("r", "u1", 300), [...replies, msg("b-last", BOT, 50), msg("q", "u1", 1)].reverse(), BOT, null, now);
  assert.deepEqual(thread?.pending.map((m) => m.id), ["q"]);
  assert.equal(thread?.history.length, GROUP_HISTORY_MESSAGES);
  assert.equal(thread?.history.at(-1)?.id, "b-last");
});

test("oldestThreadsFirst: chuỗi chờ lâu nhất trước, tối đa GROUP_THREADS_LIMIT chuỗi", () => {
  const threads = Array.from({ length: GROUP_THREADS_LIMIT + 3 }, (_, i) => ({ rootId: `t${i}`, pending: [{ createdAt: at(i) }] }));
  const picked = oldestThreadsFirst(threads);
  assert.equal(picked.length, GROUP_THREADS_LIMIT);
  assert.equal(picked[0].rootId, `t${GROUP_THREADS_LIMIT + 2}`);
  assert.equal(picked.at(-1)?.rootId, "t3");
  assert.deepEqual(oldestThreadsFirst([{ rootId: "x", pending: [] }]), []);
});
