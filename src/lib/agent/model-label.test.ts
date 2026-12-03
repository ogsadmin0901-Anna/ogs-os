import { test } from "node:test";
import assert from "node:assert/strict";
import { effortLabel, modelLabel, reportedClock, runConfigText, runConfigTitle, toRunConfig, turnCapOf } from "./model-label";

test("modelLabel: tên Claude → Opus / Sonnet / Haiku + phiên bản; lạ → nguyên văn", () => {
  assert.equal(modelLabel("claude-opus-5-5"), "Opus 5.5");
  assert.equal(modelLabel("claude-sonnet-5-5"), "Sonnet 5.5");
  assert.equal(modelLabel("claude-haiku-5-5"), "Haiku 5.5");
  assert.equal(modelLabel("claude-opus-4-5-20251101"), "Opus 4.5");
  assert.equal(modelLabel("claude-sonnet-4"), "Sonnet 4");
  assert.equal(modelLabel("claude-3-5-sonnet-20241022"), "Sonnet 3.5");
  assert.equal(modelLabel("CLAUDE-OPUS-5-5"), "Opus 5.5");
  assert.equal(modelLabel("opus"), "Opus");
  assert.equal(modelLabel("gpt-5"), "gpt-5");
  assert.equal(modelLabel("claude-opus-4-6[1m]"), "claude-opus-4-6[1m]");
  assert.equal(modelLabel(""), "—");
  assert.equal(modelLabel(null), "—");
});

test("effortLabel: mức suy nghĩ bằng lời; trống = Mặc định; lạ → nguyên văn", () => {
  assert.equal(effortLabel("xhigh"), "Rất cao");
  assert.equal(effortLabel("high"), "Cao");
  assert.equal(effortLabel("medium"), "Vừa");
  assert.equal(effortLabel("low"), "Thấp");
  assert.equal(effortLabel("max"), "Tối đa");
  assert.equal(effortLabel("HIGH"), "Cao");
  assert.equal(effortLabel(null), "Mặc định");
  assert.equal(effortLabel(undefined), "Mặc định");
  assert.equal(effortLabel(" "), "Mặc định");
  assert.equal(effortLabel("turbo"), "turbo");
});

test("turnCapOf: đọc limits.maxTurns; sai kiểu → null", () => {
  assert.equal(turnCapOf({ maxTurns: 200, maxBudgetUsd: 3 }), 200);
  assert.equal(turnCapOf({ maxTurns: 0 }), null);
  assert.equal(turnCapOf({ maxTurns: 2.5 }), null);
  assert.equal(turnCapOf({ maxTurns: "200" }), null);
  assert.equal(turnCapOf({}), null);
  assert.equal(turnCapOf([200]), null);
  assert.equal(turnCapOf(null), null);
});

test("runConfigText: model · mức suy nghĩ · lượt (bỏ lượt khi không rõ)", () => {
  assert.equal(runConfigText({ model: "claude-opus-5-5", effort: "high", maxTurns: 200 }), "Opus 5.5 · Cao · 200 lượt");
  assert.equal(runConfigText({ model: "claude-sonnet-5-5", effort: null, maxTurns: null }), "Sonnet 5.5 · Mặc định");
});

test("toRunConfig + runConfigTitle: giá trị gốc + giờ báo theo giờ VN", () => {
  const config = toRunConfig({
    agentName: "dev-1",
    model: "claude-opus-5-5",
    effort: "xhigh",
    limits: { maxTurns: 120, maxBudgetUsd: 3, runTimeoutMin: 30, dailyBudgetUsd: null },
    reportedAt: new Date("2026-11-17T07:05:00Z"),
  });
  assert.deepEqual(config, { agentName: "dev-1", model: "claude-opus-5-5", effort: "xhigh", maxTurns: 120, reportedAt: "2026-11-17T07:05:00.000Z" });
  const now = new Date("2026-11-17T09:00:00Z");
  assert.equal(runConfigTitle(config, now), "Model: claude-opus-5-5\nMức suy nghĩ: xhigh\nTrần lượt: 120\nBáo lúc 14:05");
  const unknown = { ...config, effort: null, maxTurns: null };
  assert.equal(runConfigTitle(unknown, now), "Model: claude-opus-5-5\nMức suy nghĩ: mặc định\nTrần lượt: không rõ\nBáo lúc 14:05");
});

test("reportedClock: cùng ngày VN → HH:mm; khác ngày → kèm ngày/tháng; sai → —", () => {
  const now = new Date("2026-11-17T09:00:00Z");
  assert.equal(reportedClock("2026-11-16T17:30:00Z", now), "00:30"); // 00:30 ngày 17 giờ VN
  assert.equal(reportedClock("2026-11-16T16:59:00Z", now), "23:59 16/11");
  assert.equal(reportedClock("nope", now), "—");
});
