// node:test — chạy: npx tsx --test src/lib/agent/summary-queue-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approversFrom,
  finishedAtOf,
  needsSummary,
  parseSummaryLimit,
  parseSummaryScope,
  prLinksIn,
  summaryOwnerBot,
  summaryQueues,
  SUMMARY_LIST_DEFAULT,
  SUMMARY_LIST_MAX,
  type SummaryCandidate,
} from "./summary-queue-model";

const NOW = new Date("2026-11-21T05:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

test("parseSummaryScope / parseSummaryLimit", () => {
  assert.equal(parseSummaryScope(null), "fresh");
  assert.equal(parseSummaryScope(" BACKFILL "), "backfill");
  assert.throws(() => parseSummaryScope("all"));
  assert.equal(parseSummaryLimit(null), SUMMARY_LIST_DEFAULT);
  assert.equal(parseSummaryLimit("abc"), SUMMARY_LIST_DEFAULT);
  assert.equal(parseSummaryLimit("3.7"), 3);
  assert.equal(parseSummaryLimit("999"), SUMMARY_LIST_MAX);
});

test("finishedAtOf: lần status → DONE / aiState → ai:xong mới nhất; không có → fallback", () => {
  const fallback = daysAgo(1);
  assert.equal(finishedAtOf([], fallback), fallback);
  const acts = [
    { field: "status", newValue: "DONE", createdAt: daysAgo(10) },
    { field: "aiState", newValue: "ai:xong", createdAt: daysAgo(5) },
    { field: "status", newValue: "IN_PROGRESS", createdAt: daysAgo(2) },
    { field: "aiState", newValue: "ai:dang-code", createdAt: daysAgo(3) },
  ];
  assert.deepEqual(finishedAtOf(acts, fallback), daysAgo(5));
});

test("summaryOwnerBot: Agent lên plan của dự án (nếu là bot canPlan của space) → username nhỏ nhất → null", () => {
  const bots = [
    { id: "b2", username: "po-z" },
    { id: "b1", username: "po-a" },
  ];
  assert.equal(summaryOwnerBot("b2", bots), "b2");
  assert.equal(summaryOwnerBot("human-1", bots), "b1", "planner không phải bot canPlan của space → bot nhỏ nhất");
  assert.equal(summaryOwnerBot(null, bots), "b1");
  assert.equal(summaryOwnerBot("b2", []), null);
});

test("needsSummary: chưa có mục → cần; mục trước ngày Xong mới nhất (giờ VN) → cần; cùng ngày / sau / không rõ ngày → không", () => {
  const finished = new Date("2026-11-20T18:00:00Z"); // 21/11 giờ VN
  assert.equal(needsSummary(finished, undefined), true);
  assert.equal(needsSummary(finished, "2026-11-20"), true);
  assert.equal(needsSummary(finished, "2026-11-21"), false);
  assert.equal(needsSummary(finished, "2026-11-22"), false);
  assert.equal(needsSummary(finished, null), false);
});

test("summaryQueues: chỉ việc của bot, chưa tổng kết; fresh ≤ 14 ngày, backfill cũ hơn; mới Xong trước", () => {
  const c = (code: string, ago: number, owner: string | null = "po"): SummaryCandidate => ({ id: code, code, finishedAt: daysAgo(ago), ownerBotId: owner });
  const candidates = [c("A-1", 1), c("A-2", 20), c("A-3", 3), c("A-4", 40), c("A-5", 2, "other"), c("A-6", 1), c("A-7", 13.9), c("A-3", 3)];
  const summaries = new Map<string, string | null>([["A-6", "2026-11-21"]]);
  const q = summaryQueues(candidates, summaries, "po", NOW);
  assert.deepEqual(q.fresh.map((x) => x.code), ["A-1", "A-3", "A-7"]);
  assert.deepEqual(q.backfill.map((x) => x.code), ["A-2", "A-4"]);
  assert.deepEqual(summaryQueues(candidates, summaries, "nobody", NOW), { fresh: [], backfill: [] });
});

test("prLinksIn: link PR GitHub, bỏ trùng, trần số link", () => {
  const texts = ["PR: https://github.com/Arena/qms/pull/12 và https://github.com/Arena/qms/pull/12", "xem https://github.com/a/b/pull/3)", "https://github.com/a/b/issues/4"];
  assert.deepEqual(prLinksIn(texts), ["https://github.com/Arena/qms/pull/12", "https://github.com/a/b/pull/3"]);
  assert.deepEqual(prLinksIn(texts, 1), ["https://github.com/Arena/qms/pull/12"]);
});

test("approversFrom: người rời Chờ duyệt code / bước người (không tính bot, trả về Dev, báo kẹt); bỏ trùng", () => {
  const a = (oldValue: string, newValue: string, userName: string, isBot = false, at = 1) => ({
    field: "aiState",
    oldValue,
    newValue,
    userName,
    isBot,
    createdAt: daysAgo(10 - at),
  });
  const out = approversFrom([
    a("ai:cho-duyet-code", "ai:dang-gop", "Thắng", false, 1),
    a("ai:cho-duyet-code", "ai:dang-code", "Bình", false, 2),
    a("ai:cho-duyet-code", "ai:dang-gop", "Thắng", false, 3),
    a("ai:cho-nguoi", "ai:xong", "Quyên", false, 4),
    a("ai:cho-nguoi", "ai:can-nguoi", "Lan", false, 5),
    a("ai:cho-duyet-code", "ai:dang-gop", "agent-dev", true, 6),
    { field: "status", oldValue: "ai:cho-nguoi", newValue: "DONE", userName: "X", isBot: false, createdAt: daysAgo(1) },
  ]);
  assert.deepEqual(
    out.map((o) => `${o.name}:${o.step}`),
    ["Thắng:duyet-code", "Quyên:buoc-nguoi"],
  );
});
