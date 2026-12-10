// node:test — chạy: node --import tsx --test src/lib/agent/run-checks-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_STATES, AI_STATE_LIST, type AiState } from "./pipeline";
import {
  ACTIVITY_VALUE_MAX,
  NO_CHECKS,
  activityText,
  botCheckOutcome,
  checkChoiceOf,
  checkDisplay,
  choiceToValue,
  parseBotChecksBody,
  parseCheckChoice,
  planBotChecks,
  skipsTester,
  type RunChecks,
} from "./run-checks-model";

const FROZEN = [AI_STATES.CODE_REVIEW, AI_STATES.MERGING, AI_STATES.DONE];

test("bot: ô người đã chọn (khoá) → bỏ qua, không lỗi — kể cả cùng giá trị", () => {
  for (const value of [true, false, null]) {
    for (const requested of [true, false]) {
      assert.deepEqual(botCheckOutcome({ value, locked: true }, requested, AI_STATES.ANALYZING), { kind: "ignored" });
    }
  }
});

test("bot: Bỏ qua (false) chỉ khi chưa chọn (null)", () => {
  assert.deepEqual(botCheckOutcome({ value: null, locked: false }, false, AI_STATES.ANALYZING), { kind: "set", value: false });
  assert.deepEqual(botCheckOutcome({ value: false, locked: false }, false, AI_STATES.CODING), { kind: "unchanged" });
  const off = botCheckOutcome({ value: true, locked: false }, false, AI_STATES.CODING);
  assert.equal(off.kind, "denied");
  // chỉ trước vòng kiểm (PO viết spec / Dev đang code) — Review / UI/UX / Tester và các bước sau không tắt được bước kiểm
  const before: (AiState | null)[] = [null, AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.NEEDS_CLARIFICATION, AI_STATES.SPEC_REVIEW, AI_STATES.SPEC_READY, AI_STATES.CODING, AI_STATES.DEV_BLOCKED];
  for (const s of [null, ...AI_STATE_LIST]) {
    const out = botCheckOutcome({ value: null, locked: false }, false, s);
    if (before.includes(s)) assert.deepEqual(out, { kind: "set", value: false }, String(s));
    else assert.equal(out.kind, "denied", String(s));
  }
});

test("bot: Chạy (true) được mọi lúc trừ Chờ duyệt code / Đang gộp / Xong", () => {
  for (const s of [null, ...AI_STATE_LIST]) {
    for (const value of [null, false]) {
      const out = botCheckOutcome({ value, locked: false }, true, s);
      if (FROZEN.includes(s as (typeof FROZEN)[number])) assert.equal(out.kind, "denied", `${s} (${value})`);
      else assert.deepEqual(out, { kind: "set", value: true }, `${s} (${value})`);
    }
  }
  // đã Chạy rồi → không đổi, kể cả ở bước đóng băng
  for (const s of FROZEN) assert.deepEqual(botCheckOutcome({ value: true, locked: false }, true, s), { kind: "unchanged" });
});

test("planBotChecks: từng ô độc lập — ô khoá vào ignored, ô còn lại vẫn ghi", () => {
  const current: RunChecks = { runUiux: null, runUiuxLocked: true, runTester: null, runTesterLocked: false };
  const plan = planBotChecks(current, { uiux: false, tester: false }, AI_STATES.ANALYZING);
  assert.deepEqual(plan.ignored, ["uiux"]);
  assert.deepEqual(plan.denied, []);
  assert.deepEqual(plan.changes, [{ key: "tester", from: null, to: false }]);
  assert.deepEqual(plan.next, { ...current, runTester: false });
});

test("planBotChecks: ô bị từ chối nằm trong denied, không đổi giá trị", () => {
  const current: RunChecks = { runUiux: true, runUiuxLocked: false, runTester: false, runTesterLocked: false };
  const plan = planBotChecks(current, { uiux: false, tester: true }, AI_STATES.CODE_REVIEW);
  assert.deepEqual(plan.denied.map((d) => d.key), ["uiux", "tester"]);
  assert.deepEqual(plan.changes, []);
  assert.deepEqual(plan.next, current);
});

test("planBotChecks: không gửi ô nào thì không đổi; gửi trùng giá trị → không ghi", () => {
  assert.deepEqual(planBotChecks(NO_CHECKS, {}, AI_STATES.CODING), { next: NO_CHECKS, ignored: [], denied: [], changes: [] });
  const current: RunChecks = { ...NO_CHECKS, runUiux: true };
  assert.deepEqual(planBotChecks(current, { uiux: true }, AI_STATES.CODING).changes, []);
});

test("parseBotChecksBody: nhận uiux / tester boolean + reason (cắt khoảng trắng); sai → lỗi", () => {
  assert.deepEqual(parseBotChecksBody({ uiux: false, tester: true, reason: "  sửa chữ  " }), {
    ok: true,
    value: { uiux: false, tester: true, reason: "sửa chữ" },
  });
  assert.deepEqual(parseBotChecksBody({ tester: false }), { ok: true, value: { tester: false, reason: null } });
  assert.deepEqual(parseBotChecksBody({ uiux: true, reason: "   " }), { ok: true, value: { uiux: true, reason: null } });
  for (const bad of [{}, { reason: "x" }, { uiux: "false" }, { uiux: null }, { tester: 1 }, { uiux: true, reason: 5 }, { uiux: true, extra: 1 }]) {
    assert.equal(parseBotChecksBody(bad as Record<string, unknown>).ok, false, JSON.stringify(bad));
  }
  assert.equal(parseBotChecksBody({ uiux: true, reason: "x".repeat(2001) }).ok, false);
});

test("lựa chọn trên panel: Để agent chọn / Chạy / Bỏ qua ↔ giá trị + khoá", () => {
  assert.deepEqual(choiceToValue("auto"), { value: null, locked: false });
  assert.deepEqual(choiceToValue("run"), { value: true, locked: true });
  assert.deepEqual(choiceToValue("skip"), { value: false, locked: true });
  assert.equal(checkChoiceOf(true, true), "run");
  assert.equal(checkChoiceOf(false, true), "skip");
  // chưa khoá = agent đang giữ quyền chọn, dù agent đã đặt giá trị
  assert.equal(checkChoiceOf(true, false), "auto");
  assert.equal(checkChoiceOf(null, false), "auto");
  assert.equal(parseCheckChoice("skip"), "skip");
  assert.equal(parseCheckChoice("SKIP"), null);
  assert.equal(parseCheckChoice(undefined), null);
});

test("chữ hiện trên panel: agent đã chọn → kèm tên người chọn", () => {
  assert.equal(checkDisplay(false, false, "PM-AI"), "Bỏ qua · PM-AI chọn");
  assert.equal(checkDisplay(true, false, null), "Chạy · agent chọn");
  assert.equal(checkDisplay(null, false, "PM-AI"), "Để agent chọn");
  assert.equal(checkDisplay(true, true, "Lan"), "Chạy");
  assert.equal(checkDisplay(false, true, null), "Bỏ qua");
});

test("lịch sử: chữ thường + lý do, cắt vừa cột", () => {
  assert.equal(activityText(null, false), "Để agent chọn");
  assert.equal(activityText(false, true), "Bỏ qua");
  assert.equal(activityText(true, false, "đụng tiền"), "Chạy — đụng tiền");
  assert.ok(activityText(false, false, "y".repeat(1000)).length <= ACTIVITY_VALUE_MAX);
});

test("skipsTester: chỉ khi đã chọn Bỏ qua (false)", () => {
  assert.equal(skipsTester(false), true);
  assert.equal(skipsTester(null), false);
  assert.equal(skipsTester(true), false);
});

test("pickRunChecks: tắt bot kiểm (CHECK_AGENTS_ENABLED = false) → luôn Bỏ qua + khoá, kể cả khi người đã bật Chạy; bật → giữ nguyên", async () => {
  const { pickRunChecks, CHECK_AGENTS_ENABLED } = await import("./run-checks-model");
  const turnedOn = { runUiux: true, runUiuxLocked: true, runTester: true, runTesterLocked: false };
  assert.equal(CHECK_AGENTS_ENABLED, true);
  assert.deepEqual(pickRunChecks(turnedOn, false), { runUiux: false, runUiuxLocked: true, runTester: false, runTesterLocked: true });
  assert.deepEqual(pickRunChecks(turnedOn), turnedOn);
});
