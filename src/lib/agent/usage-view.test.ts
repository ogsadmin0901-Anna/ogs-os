import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStepContext, buildUsageGroups, DEFAULT_USAGE_SORT, nextUsageSort, sortUsageGroups, usageTotals, type UsageBotFacts, type UsageRunGroup } from "./usage-view";

const dev = { id: "u-dev", name: "Agent Dev", username: "agent-dev", avatarUrl: null };
const po = { id: "u-po", name: "Agent PO", username: "agent-po", avatarUrl: null };
const helper = { id: "u-tl", name: "Trợ lý", username: "tro-ly", avatarUrl: null };
const idle = { id: "u-idle", name: "Ngủ", username: "ngu", avatarUrl: null };

const run = (over: Partial<UsageRunGroup>): UsageRunGroup => ({
  userId: dev.id,
  agentName: "dev-1",
  role: "dev",
  runs: 1,
  errors: 0,
  inputTokens: 100,
  outputTokens: 10,
  costUsd: 0.1,
  lastAt: "2026-11-12T01:00:00.000Z",
  tasks: 1,
  ...over,
});

const facts = new Map<string, UsageBotFacts>([
  [dev.id, { requests: 500, tasks: 4, lastUsedAt: "2026-11-12T03:00:00.000Z" }],
  [po.id, { requests: 80, tasks: 2, lastUsedAt: null }],
  [helper.id, { requests: 30, tasks: 0, lastUsedAt: "2026-11-12T02:00:00.000Z" }],
]);

const groups = buildUsageGroups(
  [dev, po, helper, idle],
  [
    run({ agentName: "dev-1", runs: 3, errors: 1, inputTokens: 1000, outputTokens: 200, costUsd: 1, tasks: 3 }),
    run({ agentName: "dev-2", runs: 2, inputTokens: 5000, outputTokens: 400, costUsd: 2, tasks: 2, lastAt: "2026-11-12T05:00:00.000Z" }),
    run({ userId: po.id, agentName: "po", role: "po", runs: 4, inputTokens: 300, outputTokens: 30, costUsd: 0.5, tasks: 2 }),
    // Cùng bản chạy po, đổi vai giữa kỳ (cũ hơn) → gộp, vai = vai lượt mới nhất.
    run({ userId: po.id, agentName: "po", role: "research", runs: 1, inputTokens: 10, outputTokens: 1, costUsd: 0, tasks: 1, lastAt: "2026-11-01T00:00:00.000Z" }),
  ],
  facts,
);

test("nhóm theo bot: bot có lượt chạy hoặc request; bot không có gì bị bỏ", () => {
  assert.deepEqual(groups.map((g) => g.bot.id), [dev.id, po.id, helper.id]);
  const tl = groups[2];
  assert.equal(tl.instances.length, 0);
  assert.equal(tl.total.requests, 30);
  assert.equal(tl.total.runs, 0);
});

test("bot nhiều bản chạy: request chỉ ở dòng tổng; dòng tổng cộng số, task theo bot", () => {
  const g = groups[0];
  assert.deepEqual(g.instances.map((r) => r.requests), [null, null]);
  assert.equal(g.total.requests, 500);
  assert.equal(g.total.runs, 5);
  assert.equal(g.total.errors, 1);
  assert.equal(g.total.inputTokens, 6000);
  assert.equal(g.total.costUsd, 3);
  assert.equal(g.total.tasks, 4);
  assert.equal(g.total.lastAt, "2026-11-12T05:00:00.000Z");
  assert.equal(g.total.role, "dev");
});

test("bot 1 bản chạy: request nằm ở dòng bản chạy; đổi vai giữa kỳ → gộp 1 dòng", () => {
  const g = groups[1];
  assert.equal(g.instances.length, 1);
  assert.equal(g.instances[0].requests, 80);
  assert.equal(g.instances[0].role, "po");
  assert.equal(g.instances[0].runs, 5);
  assert.equal(g.instances[0].inputTokens, 310);
});

test("usageTotals: request + lượt + token vào/ra + tiền", () => {
  assert.deepEqual(usageTotals(groups), { requests: 610, runs: 10, errors: 1, tokens: 6000 + 600 + 310 + 31, costUsd: 3.5 });
});

test("sắp xếp mặc định token giảm dần, bản chạy trong nhóm cũng theo cột; không đổi mảng gốc", () => {
  const sorted = sortUsageGroups(groups, DEFAULT_USAGE_SORT);
  assert.deepEqual(sorted.map((g) => g.bot.id), [dev.id, po.id, helper.id]);
  assert.deepEqual(sorted[0].instances.map((r) => r.agentName), ["dev-2", "dev-1"]);
  const byRequests = sortUsageGroups(groups, { key: "requests", dir: "asc" });
  assert.deepEqual(byRequests.map((g) => g.bot.id), [helper.id, po.id, dev.id]);
  const byName = sortUsageGroups(groups, { key: "name", dir: "asc" });
  assert.deepEqual(byName.map((g) => g.bot.name), ["Agent Dev", "Agent PO", "Trợ lý"]);
  assert.deepEqual(groups[0].instances.map((r) => r.agentName), ["dev-1", "dev-2"]);
});

test("nextUsageSort: cùng cột đảo chiều; cột chữ tăng dần, cột số giảm dần", () => {
  assert.deepEqual(nextUsageSort(DEFAULT_USAGE_SORT, "tokens"), { key: "tokens", dir: "asc" });
  assert.deepEqual(nextUsageSort(DEFAULT_USAGE_SORT, "name"), { key: "name", dir: "asc" });
  assert.deepEqual(nextUsageSort(DEFAULT_USAGE_SORT, "cost"), { key: "cost", dir: "desc" });
});

test("buildUsageDays: mỗi ngày 1 dòng kể cả ngày trống; request null khi không chia được", async () => {
  const { buildUsageDays } = await import("./usage-view");
  const lite = [
    { day: "2026-11-11", taskCode: "EXC-1", inputTokens: 10, outputTokens: 1, costUsd: 0.1, ok: true },
    { day: "2026-11-11", taskCode: null, inputTokens: 5, outputTokens: 0, costUsd: 0, ok: false },
    { day: "2026-11-12", taskCode: "EXC-2", inputTokens: 1, outputTokens: 1, costUsd: 0, ok: true },
  ];
  const days = buildUsageDays(["2026-11-10", "2026-11-11", "2026-11-12"], lite, new Map([["2026-11-12", 7]]));
  assert.deepEqual(days[0], { day: "2026-11-10", requests: 0, runs: 0, errors: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 });
  assert.equal(days[1].runs, 2);
  assert.equal(days[1].errors, 1);
  assert.equal(days[1].inputTokens, 15);
  assert.equal(days[2].requests, 7);
  assert.equal(buildUsageDays(["2026-11-12"], lite, null)[0].requests, null);
});

test("topUsageTasks: cộng theo mã, bỏ lượt không gắn task, nhiều token trước, tối đa N", async () => {
  const { topUsageTasks } = await import("./usage-view");
  const r = (taskCode: string | null, tokens: number) => ({ day: "2026-11-12", taskCode, inputTokens: tokens, outputTokens: 0, costUsd: 0.01, ok: true });
  const top = topUsageTasks([r("EXC-1", 10), r("EXC-2", 50), r("EXC-1", 45), r(null, 999), r("EXC-3", 1)], 2);
  assert.deepEqual(top.map((t) => [t.taskCode, t.tokens, t.runs]), [["EXC-1", 55, 2], ["EXC-2", 50, 1]]);
});

const parts = (over: Partial<Record<string, number>>) => ({ role: 0, step: 0, task: 0, comments: 0, knowledge: 0, memory: 0, diff: 0, other: 0, ...over });

test("buildStepContext: trung bình ký tự từng phần theo bước (chỉ lượt có số đo), bước tốn nhiều nhất trước", () => {
  const rows = buildStepContext([
    { step: "code", promptParts: parts({ role: 1000, memory: 3000 }) },
    { step: "code", promptParts: parts({ role: 1000, memory: 4001 }) },
    { step: "code", promptParts: null },
    { step: "review", promptParts: parts({ diff: 20_000 }) },
    { step: "cham-feedback", promptParts: null },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.step, r.runs, r.avgTotal]),
    [
      ["review", 1, 20_000],
      ["code", 2, 4_501],
    ],
  );
  assert.equal(rows[1].avg.role, 1000);
  assert.equal(rows[1].avg.memory, 3501, "làm tròn");
  assert.equal(rows[1].avg.task, 0);
});

test("buildStepContext: không lượt nào có số đo → rỗng", () => {
  assert.deepEqual(buildStepContext([{ step: "code", promptParts: null }]), []);
});
