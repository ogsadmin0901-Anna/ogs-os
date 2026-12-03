// node:test — chạy: npx tsx --test src/lib/agent/workflow-flow-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_STATES, AI_STATE_LIST, canTransition, type AiState } from "./pipeline";
import { NO_CHECKS, type RunChecks } from "./run-checks-model";
import {
  WORKFLOW_STEP_KEYS,
  defaultSteps,
  effectiveWorkflow,
  insertStep,
  patchBuiltin,
  removeStep,
  replaceStep,
  type BuiltinStep,
  type EffectiveWorkflow,
  type WorkflowStepEntry,
  type WorkflowStepKey,
  type WorkflowSteps,
} from "./workflow-model";
import {
  advanceRoleOf,
  agentStepRole,
  approveCommentFor,
  assignedBotOf,
  averageStepDurations,
  currentStepOf,
  nextStep,
  nextTarget,
  parseAdvanceBody,
  pendingAllowed,
  pendingRole,
  pendingForBot,
  relocateTarget,
  resumableStep,
  skipComment,
  stepBotOf,
  stepOfState,
  testingPathBlock,
  workflowClaimBlock,
  workflowEdge,
  workflowEdgeAllowed,
} from "./workflow-flow-model";

function steps(patch: Partial<Record<WorkflowStepKey, Partial<Omit<BuiltinStep, "id">>>> = {}): WorkflowSteps {
  return WORKFLOW_STEP_KEYS.reduce((s, key) => (patch[key] ? patchBuiltin(s, key, patch[key]) : s), defaultSteps());
}
const off = { enabled: false } as const;
const offCheck = { enabled: false, mode: "off" } as const;
const facts = (item: { labels?: string[]; checks?: Partial<RunChecks> } = {}) => ({ labels: item.labels ?? ["giao-dien"], checks: { ...NO_CHECKS, ...item.checks } });
function wf(patch: Parameters<typeof steps>[0] = {}, item: { labels?: string[]; checks?: Partial<RunChecks> } = {}): EffectiveWorkflow {
  return effectiveWorkflow("Story", steps(patch), facts(item));
}
const of = (s: WorkflowSteps, item: { labels?: string[]; checks?: Partial<RunChecks> } = {}) => effectiveWorkflow("Story", s, facts(item));

const agentStep = (id: string, title: string, patch: Partial<WorkflowStepEntry> = {}): WorkflowStepEntry => ({
  id, kind: "agent", title, enabled: true, instructions: "", doer: { role: "uiux", botId: null }, ...patch,
});
const humanStep = (id: string, title: string, patch: Partial<WorkflowStepEntry> = {}): WorkflowStepEntry => ({
  id, kind: "human", title, enabled: true, instructions: "", doer: { personId: null }, ...patch,
});

/** Spec mục 10: "Tester → Review → Người test tay (admin) → Duyệt (người chỉ định) → Gộp → Deploy dev (người)". */
function flexSteps(): WorkflowSteps {
  const d = defaultSteps();
  const at = (k: string) => d.list.find((e) => e.id === k) as WorkflowStepEntry;
  return {
    v: 2,
    list: [
      at("spec"),
      at("code"),
      at("tester"),
      { ...at("review"), doer: { botId: "u_bot_review2" } },
      agentStep("c_mkt1", "Marketing duyệt nội dung", { doer: { role: "uiux", botId: "u_bot_mkt" } }),
      humanStep("c_test1", "Người test tay", { doer: { personId: "u_admin" } }),
      at("uiux"),
      { ...at("approve"), doer: { personId: "u_binh" } },
      at("merge"),
      humanStep("c_dep01", "Deploy dev"),
    ],
  };
}

// ---------- Bản cũ để so (chép nguyên workflow-model.ts trước 2026-11-20) ----------

const LEGACY_ENTRY: Partial<Record<WorkflowStepKey, AiState>> = {
  review: AI_STATES.REVIEW,
  uiux: AI_STATES.UIUX,
  tester: AI_STATES.QA,
  approve: AI_STATES.CODE_REVIEW,
  merge: AI_STATES.MERGING,
};
function legacyNextStateAfter(w: EffectiveWorkflow, after: "code" | "review" | "uiux" | "tester" | "approve"): AiState {
  for (const key of WORKFLOW_STEP_KEYS.slice(WORKFLOW_STEP_KEYS.indexOf(after) + 1)) {
    if (w.steps[key].enabled) return LEGACY_ENTRY[key] ?? AI_STATES.DONE;
  }
  return AI_STATES.DONE;
}

/** Mọi tổ hợp bật / tắt của 7 bước (hiệu lực) trên quy trình dựng sẵn (thứ tự cũ). */
function* allCombos(): Generator<EffectiveWorkflow> {
  for (let mask = 0; mask < 1 << WORKFLOW_STEP_KEYS.length; mask++) {
    const patch: Parameters<typeof steps>[0] = {};
    WORKFLOW_STEP_KEYS.forEach((k, i) => {
      if (!(mask & (1 << i))) patch[k] = k === "uiux" || k === "tester" ? offCheck : off;
    });
    yield wf(patch);
  }
}

test("§10: quy trình mặc định — nextStep ≡ nextStateAfter cũ trên MỌI tổ hợp bật / tắt (128 × 5)", () => {
  let n = 0;
  for (const w of allCombos()) {
    for (const after of ["code", "review", "uiux", "tester", "approve"] as const) {
      assert.equal(nextTarget(w, after)?.state, legacyNextStateAfter(w, after), `${after} / ${JSON.stringify(w.steps)}`);
      n++;
    }
    // Gộp xong → Xong (như cạnh cũ Đang gộp → Xong).
    assert.equal(nextTarget(w, "merge")?.state, AI_STATES.DONE);
  }
  assert.equal(n, 640);
});

test("§10: quy trình mặc định, mọi tổ hợp — cạnh đi tới bot được = đúng cạnh cũ (luồng cũ ∪ workflowEdge cũ) trừ cạnh vào bước đã tắt", () => {
  const SOURCES: AiState[] = [AI_STATES.CODING, AI_STATES.REVIEW, AI_STATES.UIUX, AI_STATES.QA];
  const after: Record<string, "code" | "review" | "uiux" | "tester"> = {
    [AI_STATES.CODING]: "code",
    [AI_STATES.REVIEW]: "review",
    [AI_STATES.UIUX]: "uiux",
    [AI_STATES.QA]: "tester",
  };
  for (const w of allCombos()) {
    for (const from of SOURCES) {
      const expected = legacyNextStateAfter(w, after[from]);
      for (const to of AI_STATE_LIST) {
        const v = workflowEdge(w, from, to, null);
        if (to === expected) assert.equal(v, "next", `${from} → ${to}`);
        else if (v === "next") assert.fail(`${from} → ${to} không phải bước kế`);
      }
    }
  }
});

// ---------- Bước kế ----------

test("bước kế: mặc định đi Review → UI/UX → Tester → duyệt → gộp → Xong", () => {
  const w = wf();
  assert.equal(nextTarget(w, "code")?.state, AI_STATES.REVIEW);
  assert.equal(nextTarget(w, "review")?.state, AI_STATES.UIUX);
  assert.equal(nextTarget(w, "uiux")?.state, AI_STATES.QA);
  assert.equal(nextTarget(w, "tester")?.state, AI_STATES.CODE_REVIEW);
  assert.equal(nextTarget(w, "approve")?.state, AI_STATES.MERGING);
  assert.deepEqual(nextTarget(w, "merge"), { state: AI_STATES.DONE, step: null });
  assert.equal(nextTarget(w, "c_nope"), null, "bước không còn");
  assert.equal(nextStep(w, "c_nope"), undefined);
});

test("bước kế: uiux / tester chế độ po / on / off + ô người khoá", () => {
  assert.equal(nextTarget(wf({}, { labels: [] }), "review")?.state, AI_STATES.QA, "po, không giao diện → bỏ UI/UX");
  assert.equal(nextTarget(wf({ uiux: { mode: "on" } }, { labels: [] }), "review")?.state, AI_STATES.UIUX);
  assert.equal(nextTarget(wf({ uiux: offCheck }), "review")?.state, AI_STATES.QA);
  assert.equal(nextTarget(wf({ uiux: offCheck }, { checks: { runUiux: true, runUiuxLocked: true } }), "review")?.state, AI_STATES.UIUX);
  assert.equal(nextTarget(wf({}, { checks: { runTester: false } }), "uiux")?.state, AI_STATES.CODE_REVIEW);
  assert.equal(nextTarget(wf({ tester: { mode: "on" } }, { checks: { runTester: false } }), "uiux")?.state, AI_STATES.QA);
});

test("bước kế: quy trình linh động — đổi thứ tự, bước agent / người tự thêm, bước người sau gộp, hết bước → Xong", () => {
  const w = of(flexSteps());
  assert.deepEqual([nextTarget(w, "code")?.state, nextTarget(w, "code")?.step?.id], [AI_STATES.QA, "tester"]);
  assert.equal(nextTarget(w, "tester")?.state, AI_STATES.REVIEW);
  assert.deepEqual([nextTarget(w, "review")?.state, nextTarget(w, "review")?.step?.id], [AI_STATES.AGENT_STEP, "c_mkt1"]);
  assert.deepEqual([nextTarget(w, "c_mkt1")?.state, nextTarget(w, "c_mkt1")?.step?.id], [AI_STATES.HUMAN_STEP, "c_test1"]);
  assert.equal(nextTarget(w, "c_test1")?.state, AI_STATES.UIUX);
  assert.equal(nextTarget(w, "approve")?.state, AI_STATES.MERGING);
  assert.deepEqual([nextTarget(w, "merge")?.state, nextTarget(w, "merge")?.step?.id], [AI_STATES.HUMAN_STEP, "c_dep01"]);
  assert.deepEqual(nextTarget(w, "c_dep01"), { state: AI_STATES.DONE, step: null });
  // Bước tắt bị bỏ qua (cả bước tự thêm); approve / merge tắt.
  const s2 = replaceStep(flexSteps(), "c_mkt1", agentStep("c_mkt1", "Marketing duyệt nội dung", { enabled: false }));
  assert.equal(nextTarget(of(s2), "review")?.step?.id, "c_test1");
  const noMerge = patchBuiltin(patchBuiltin(flexSteps(), "merge", { enabled: false }), "approve", { enabled: false });
  assert.equal(nextTarget(of(noMerge, { labels: [] }), "c_test1")?.step?.id, "c_dep01", "UI/UX tắt (không giao diện), duyệt + gộp tắt → bước người sau gộp");
});

// ---------- Cạnh được / không được ----------

test("cạnh: đi tới chỉ đúng bước kế; nhảy cóc / vào bước tắt / lùi theo thứ tự → không", () => {
  const w = of(flexSteps());
  assert.equal(workflowEdge(w, AI_STATES.CODING, AI_STATES.QA, null), "next");
  assert.equal(workflowEdge(w, AI_STATES.CODING, AI_STATES.REVIEW, null), "wrong-order", "thứ tự mới: Tester trước Review");
  assert.equal(workflowEdge(w, AI_STATES.QA, AI_STATES.CODE_REVIEW, null), "wrong-order");
  assert.equal(workflowEdge(w, AI_STATES.REVIEW, AI_STATES.AGENT_STEP, null), "next");
  assert.equal(workflowEdge(w, AI_STATES.REVIEW, AI_STATES.HUMAN_STEP, null), "wrong-order");
  assert.equal(workflowEdge(w, AI_STATES.AGENT_STEP, AI_STATES.HUMAN_STEP, "c_mkt1"), "next");
  assert.equal(workflowEdge(w, AI_STATES.AGENT_STEP, AI_STATES.UIUX, "c_mkt1"), "wrong-order");
  assert.equal(workflowEdge(w, AI_STATES.AGENT_STEP, AI_STATES.HUMAN_STEP, "c_gone"), "wrong-order", "con trỏ không còn");
  assert.equal(workflowEdge(w, AI_STATES.MERGING, AI_STATES.DONE, null), "wrong-order", "còn bước Deploy dev sau gộp");
  assert.equal(workflowEdge(w, AI_STATES.MERGING, AI_STATES.HUMAN_STEP, null), "next");
  // Đi lùi / đường cũ: luật cũ.
  assert.equal(workflowEdge(w, AI_STATES.AGENT_STEP, AI_STATES.CODING, "c_mkt1"), "other");
  assert.equal(workflowEdge(w, AI_STATES.MERGING, AI_STATES.CODE_REVIEW, null), "other");
  assert.equal(workflowEdge(w, AI_STATES.QA, AI_STATES.TESTING, null), "other");
  assert.equal(workflowEdge(w, AI_STATES.CODING, AI_STATES.TESTING, null), "other");
  assert.equal(workflowEdge(w, AI_STATES.REVIEW, AI_STATES.NEEDS_HUMAN, null), "other");
  // Bước người: bot không rời (kể cả cạnh "next").
  assert.equal(workflowEdgeAllowed(w, AI_STATES.HUMAN_STEP, AI_STATES.UIUX, "c_test1"), false);
  assert.equal(workflowEdgeAllowed(w, AI_STATES.AGENT_STEP, AI_STATES.HUMAN_STEP, "c_mkt1"), true);
  // Cạnh agent → agent cùng trạng thái chung.
  const twoAgents = insertStep(flexSteps(), 5, agentStep("c_mkt2", "Kiểm thêm"));
  assert.equal(workflowEdge(of(twoAgents), AI_STATES.AGENT_STEP, AI_STATES.AGENT_STEP, "c_mkt1"), "next");
});

test("cạnh mặc định: Review tắt → Dev giao thẳng UI/UX; không vào bước đã tắt; Dev → Xong khi mọi bước sau tắt", () => {
  const a = wf({ review: off });
  assert.equal(workflowEdgeAllowed(a, AI_STATES.CODING, AI_STATES.UIUX), true);
  assert.equal(workflowEdgeAllowed(a, AI_STATES.CODING, AI_STATES.QA), false);
  assert.equal(workflowEdgeAllowed(a, AI_STATES.CODING, AI_STATES.REVIEW), false, "không vào bước đã tắt (cạnh cũ liền kề cũng bị chặn)");
  const all = wf({ review: off, uiux: offCheck, tester: offCheck, approve: off, merge: off });
  assert.equal(workflowEdgeAllowed(all, AI_STATES.CODING, AI_STATES.DONE), true);
  // Mặc định mọi bước bật: cạnh liền kề cũ vẫn được.
  for (const [from, to] of [[AI_STATES.CODING, AI_STATES.REVIEW], [AI_STATES.REVIEW, AI_STATES.UIUX], [AI_STATES.UIUX, AI_STATES.QA], [AI_STATES.QA, AI_STATES.CODE_REVIEW]] as const) {
    assert.equal(workflowEdgeAllowed(wf(), from, to), true, `${from} → ${to}`);
    assert.equal(canTransition(from, to), true);
  }
});

test("Chờ duyệt code: bot rời được CHỈ khi quy trình tắt người duyệt, tới đúng bước kế", () => {
  for (const to of AI_STATE_LIST) assert.equal(workflowEdgeAllowed(wf(), AI_STATES.CODE_REVIEW, to), false, `mặc định → ${to}`);
  const offApprove = wf({ approve: off });
  assert.equal(workflowEdgeAllowed(offApprove, AI_STATES.CODE_REVIEW, AI_STATES.MERGING), true);
  assert.equal(workflowEdgeAllowed(offApprove, AI_STATES.CODE_REVIEW, AI_STATES.DONE), false, "gộp còn bật");
  assert.equal(workflowEdgeAllowed(offApprove, AI_STATES.CODE_REVIEW, AI_STATES.CODING), false, "Góp ý vẫn là việc của người");
  assert.match(skipComment(offApprove, AI_STATES.CODE_REVIEW, AI_STATES.MERGING) ?? "", /tự gộp/);
});

test("bình luận tự ghi khi bỏ bước người duyệt / gộp", () => {
  assert.match(skipComment(wf({ approve: off }), AI_STATES.QA, AI_STATES.MERGING) ?? "", /không có bước người duyệt — tự gộp/);
  const both = skipComment(wf({ approve: off, merge: off }), AI_STATES.QA, AI_STATES.DONE) ?? "";
  assert.match(both, /không có bước người duyệt, không có bước gộp — người gộp PR/);
  assert.equal(skipComment(wf(), AI_STATES.QA, AI_STATES.CODE_REVIEW), null);
  assert.equal(skipComment(wf({ review: off }), AI_STATES.CODING, AI_STATES.UIUX), null);
  // Bỏ người duyệt rồi vào bước người sau gộp (gộp tắt).
  const flex = of(patchBuiltin(patchBuiltin(flexSteps(), "approve", { enabled: false }), "merge", { enabled: false }));
  assert.match(skipComment(flex, AI_STATES.UIUX, AI_STATES.HUMAN_STEP) ?? "", /người gộp PR/);
});

test("Duyệt code: bình luận theo đích (gộp / bỏ gộp / bước tự thêm)", () => {
  assert.match(approveCommentFor(wf(), nextTarget(wf(), "approve")!), /gộp vào nhánh dev/);
  const noMerge = wf({ merge: off });
  assert.match(approveCommentFor(noMerge, nextTarget(noMerge, "approve")!), /người gộp PR/);
  const s = insertStep(defaultSteps(), 6, agentStep("c_after", "Kiểm sau duyệt"));
  const w = of(s);
  assert.equal(nextTarget(w, "approve")?.step?.id, "c_after");
  assert.match(approveCommentFor(w, nextTarget(w, "approve")!), /chuyển sang bước "Kiểm sau duyệt"/);
});

test("nhận việc khi bước tắt (Dev / PO)", () => {
  assert.match(workflowClaimBlock(wf({ code: off }), null, AI_STATES.CODING) ?? "", /không có bước Agent Dev/);
  assert.equal(workflowClaimBlock(wf({ code: off }), AI_STATES.REVIEW, AI_STATES.CODING), null);
  assert.match(workflowClaimBlock(wf({ spec: off }), AI_STATES.NEW, AI_STATES.ANALYZING) ?? "", /không có bước Agent PO/);
});

// ---------- Bước đang đứng / làm tiếp ----------

test("bước việc đang đứng: theo nhãn (dựng sẵn) / con trỏ (tự thêm, đúng loại)", () => {
  const w = of(flexSteps());
  assert.equal(currentStepOf(w, AI_STATES.SPEC_READY, null)?.id, "code");
  assert.equal(currentStepOf(w, AI_STATES.HUMAN_STEP, "c_test1")?.title, "Người test tay");
  assert.equal(currentStepOf(w, AI_STATES.HUMAN_STEP, "c_mkt1"), null, "con trỏ chỉ bước agent mà nhãn là bước người");
  assert.equal(currentStepOf(w, AI_STATES.DONE, null), null);
  assert.equal(currentStepOf(w, AI_STATES.NEEDS_HUMAN, "c_test1"), null);
  assert.equal(resumableStep(w, AI_STATES.HUMAN_STEP, "c_test1")?.id, "c_test1");
  assert.equal(resumableStep(w, AI_STATES.AGENT_STEP, "c_test1"), null);
  assert.equal(resumableStep(w, AI_STATES.HUMAN_STEP, null), null);
  assert.equal(stepOfState(AI_STATES.TESTING), "tester");
  assert.equal(stepOfState(AI_STATES.AGENT_STEP), null);
});

// ---------- /pending + người làm ----------

test("pending: vai của bước tắt không thấy việc; bước agent tự thêm → vai theo kiểu agent; bước người → không bot nào", () => {
  const c = steps({ code: off, review: off, spec: off });
  assert.equal(pendingAllowed(c, NO_CHECKS, AI_STATES.CODING, "dev"), false);
  assert.equal(pendingAllowed(c, NO_CHECKS, AI_STATES.REVIEW, "review"), false);
  assert.equal(pendingAllowed(c, NO_CHECKS, AI_STATES.DEV_BLOCKED, "pm"), true);
  // Review soát phần gộp (việc ở ai:dang-gop) cũng là bước Review: Review tắt → không giao (bộ chạy Dev không nhờ soát khi Review tắt).
  assert.equal(pendingAllowed(c, NO_CHECKS, AI_STATES.MERGING, "review"), false);
  assert.equal(pendingAllowed(defaultSteps(), NO_CHECKS, AI_STATES.MERGING, "review"), true);
  assert.equal(pendingAllowed(steps({ uiux: offCheck }), NO_CHECKS, AI_STATES.UIUX, "uiux"), false);
  assert.equal(pendingAllowed(defaultSteps(), { ...NO_CHECKS, runUiux: false }, AI_STATES.UIUX, "uiux"), true);
  const s = flexSteps();
  assert.equal(agentStepRole(s, "c_mkt1"), "uiux");
  assert.equal(agentStepRole(s, "c_test1"), null);
  assert.equal(pendingAllowed(s, NO_CHECKS, AI_STATES.AGENT_STEP, "uiux", "c_mkt1"), true);
  assert.equal(pendingAllowed(s, NO_CHECKS, AI_STATES.AGENT_STEP, "review", "c_mkt1"), false);
  assert.equal(pendingAllowed(s, NO_CHECKS, AI_STATES.AGENT_STEP, "uiux", "c_gone"), false);
  assert.equal(pendingAllowed(s, NO_CHECKS, AI_STATES.HUMAN_STEP, "pm", "c_test1"), false);
});

test("pending + rời bước: bước giao riêng 1 bot → chỉ bot đó thấy / đi tiếp", () => {
  const s = flexSteps();
  assert.equal(assignedBotOf(s, AI_STATES.REVIEW, null), "u_bot_review2");
  assert.equal(pendingForBot(s, AI_STATES.REVIEW, null, "u_bot_review2"), true);
  assert.equal(pendingForBot(s, AI_STATES.REVIEW, null, "u_other"), false);
  assert.equal(pendingForBot(s, AI_STATES.QA, null, "u_other"), true, "Tester để trống = bot nào cũng được");
  assert.equal(pendingForBot(s, AI_STATES.AGENT_STEP, "c_mkt1", "u_other"), false);
  assert.equal(pendingForBot(s, AI_STATES.AGENT_STEP, "c_mkt1", "u_bot_mkt"), true);
  const w = of(s);
  assert.equal(stepBotOf(w, AI_STATES.REVIEW, null), "u_bot_review2");
  assert.equal(stepBotOf(w, AI_STATES.AGENT_STEP, "c_mkt1"), "u_bot_mkt");
  assert.equal(stepBotOf(w, AI_STATES.HUMAN_STEP, "c_test1"), null);
  assert.equal(stepBotOf(w, AI_STATES.CODING, null), null);
});

// ---------- /advance ----------

test("/advance: body + vai người gọi", () => {
  assert.deepEqual(parseAdvanceBody({ from: AI_STATES.REVIEW }), { ok: true, value: { from: AI_STATES.REVIEW, step: null } });
  assert.deepEqual(parseAdvanceBody({ from: AI_STATES.AGENT_STEP, step: "c_mkt1" }), { ok: true, value: { from: AI_STATES.AGENT_STEP, step: "c_mkt1" } });
  assert.equal(parseAdvanceBody({ from: AI_STATES.AGENT_STEP }).ok, false, "thiếu step");
  assert.equal(parseAdvanceBody({ from: "ai:la" }).ok, false);
  assert.equal(parseAdvanceBody({ from: AI_STATES.REVIEW, to: AI_STATES.DONE }).ok, false, "không nhận to");
  assert.equal(parseAdvanceBody({ from: AI_STATES.REVIEW, step: "../x" }).ok, false);
  const w = of(flexSteps());
  assert.equal(advanceRoleOf(w, AI_STATES.CODING, null), "dev");
  assert.equal(advanceRoleOf(w, AI_STATES.MERGING, null), "dev");
  assert.equal(advanceRoleOf(w, AI_STATES.AGENT_STEP, "c_mkt1"), "uiux");
  assert.equal(advanceRoleOf(w, AI_STATES.CODE_REVIEW, null), null);
});

// ---------- Quy trình bị sửa khi có việc đứng ở bước tự thêm ----------

test("xoá / tắt bước còn việc → bước kế theo bản cũ (bước đầu tiên còn bật ở bản mới)", () => {
  const before = flexSteps();
  const after = removeStep(before, "c_mkt1");
  const t = relocateTarget(of(before), of(after), "c_mkt1");
  assert.deepEqual([t.state, t.step?.id], [AI_STATES.HUMAN_STEP, "c_test1"]);
  // Xoá cả 2 bước liền nhau → bỏ qua cả 2.
  const both = removeStep(removeStep(before, "c_mkt1"), "c_test1");
  assert.equal(relocateTarget(of(before), of(both), "c_mkt1").state, AI_STATES.UIUX);
  // Xoá bước người sau gộp (cuối) → Xong.
  assert.deepEqual(relocateTarget(of(before), of(removeStep(before, "c_dep01")), "c_dep01"), { state: AI_STATES.DONE, step: null });
});

// ---------- Thời gian trung bình ----------

test("thời gian trung bình: bước dựng sẵn theo nhãn, bước tự thêm theo con trỏ (dòng aiStep)", () => {
  const t = (min: number) => new Date(Date.UTC(2026, 10, 20, 0, min));
  const avg = averageStepDurations([
    [
      { newValue: AI_STATES.CODING, createdAt: t(0) },
      { newValue: AI_STATES.REVIEW, createdAt: t(60) }, // code 60
      { field: "aiStep", newValue: "c_mkt1", createdAt: t(70) },
      { newValue: AI_STATES.AGENT_STEP, createdAt: t(70) }, // review 10
      { field: "aiStep", newValue: "c_test1", createdAt: t(80) }, // c_mkt1 10 (cùng trạng thái chung, đổi con trỏ)
      { newValue: AI_STATES.HUMAN_STEP, createdAt: t(80) },
      { field: "aiStep", newValue: null, createdAt: t(110) },
      { newValue: AI_STATES.UIUX, createdAt: t(110) }, // c_test1 30
    ],
  ]);
  assert.deepEqual(avg.code, { avgMs: 60 * 60_000, samples: 1 });
  assert.deepEqual(avg.review, { avgMs: 10 * 60_000, samples: 1 });
  assert.deepEqual(avg.c_mkt1, { avgMs: 10 * 60_000, samples: 1 });
  assert.deepEqual(avg.c_test1, { avgMs: 30 * 60_000, samples: 1 });
  assert.equal(avg.uiux, null);
  assert.equal(avg.spec, null);
});

test("thời gian trung bình (bản cũ): gộp trạng thái liền nhau cùng bước, bỏ lượt chưa rời bước, dòng lạ", () => {
  const t = (min: number) => new Date(Date.UTC(2026, 10, 18, 0, min));
  const avg = averageStepDurations([
    [
      { newValue: AI_STATES.NEW, createdAt: t(0) },
      { newValue: AI_STATES.ANALYZING, createdAt: t(5) },
      { newValue: AI_STATES.SPEC_READY, createdAt: t(20) },
      { newValue: AI_STATES.CODING, createdAt: t(25) },
      { newValue: AI_STATES.REVIEW, createdAt: t(85) },
    ],
    [
      { newValue: AI_STATES.CODE_REVIEW, createdAt: t(10) },
      { newValue: "lạ", createdAt: t(5) },
      { newValue: AI_STATES.MERGING, createdAt: t(40) },
      { newValue: AI_STATES.DONE, createdAt: t(42) },
    ],
  ]);
  assert.deepEqual(avg.spec, { avgMs: 20 * 60_000, samples: 1 });
  assert.deepEqual(avg.code, { avgMs: 65 * 60_000, samples: 1 });
  assert.deepEqual(avg.approve, { avgMs: 30 * 60_000, samples: 1 });
  assert.deepEqual(avg.merge, { avgMs: 2 * 60_000, samples: 1 });
  assert.equal(avg.review, null);
});

test("bước người trong khúc kiểm: Code → bước người → Soát code", () => {
  const w = of(insertStep(defaultSteps(), 2, humanStep("c_test1", "Người test tay")));
  assert.equal(nextTarget(w, "code")?.state, AI_STATES.HUMAN_STEP);
  assert.equal(nextTarget(w, "c_test1")?.state, AI_STATES.REVIEW);
});

test("vá bảo mật: đường cũ → Chờ người test không nhảy qua bước tự thêm còn bật / người duyệt được chỉ định", () => {
  // Quy trình mặc định (không bước tự thêm, người duyệt để trống): giữ đường cũ việc không có nhánh.
  assert.equal(testingPathBlock(wf(), AI_STATES.QA, null), null);
  assert.equal(testingPathBlock(wf(), AI_STATES.CODING, null), null);
  // Còn bước tự thêm đang bật phía sau → chặn (Tester → Chờ test bỏ qua "Người test tay").
  const flex = of(flexSteps());
  assert.match(testingPathBlock(flex, AI_STATES.QA, null) ?? "", /còn bước "Marketing duyệt nội dung"/);
  assert.match(testingPathBlock(flex, AI_STATES.CODING, null) ?? "", /còn bước/);
  // Bước tự thêm đã tắt / nằm trước bước hiện tại → không tính; người duyệt chỉ định phía sau → chặn.
  const onlyBefore = insertStep(defaultSteps(), 2, humanStep("c_test1", "Người test tay"));
  assert.equal(testingPathBlock(of(onlyBefore), AI_STATES.QA, null), null);
  assert.match(testingPathBlock(of(onlyBefore), AI_STATES.CODING, null) ?? "", /Người test tay/);
  const designated = replaceStep(defaultSteps(), "approve", { id: "approve", enabled: true, instructions: "", doer: { personId: "u_binh" } });
  assert.match(testingPathBlock(of(designated), AI_STATES.QA, null) ?? "", /Người duyệt code/);
  assert.equal(testingPathBlock(of(patchBuiltin(designated, "approve", { enabled: false })), AI_STATES.QA, null), null);
  // Làm tiếp sau kẹt ở bước không rõ (PO / null) → tính từ sau Code.
  assert.match(testingPathBlock(flex, null, null) ?? "", /còn bước/);
  assert.match(testingPathBlock(flex, AI_STATES.ANALYZING, null) ?? "", /còn bước/);
});

test("pending: lời nhờ Review soát phần gộp mà bước Review đã tắt → về Dev (không treo việc ở ai:dang-gop)", () => {
  const noReview = steps({ review: off });
  assert.equal(pendingRole(noReview, NO_CHECKS, AI_STATES.MERGING, "review"), "dev");
  assert.equal(pendingRole(defaultSteps(), NO_CHECKS, AI_STATES.MERGING, "review"), "review");
  assert.equal(pendingRole(noReview, NO_CHECKS, AI_STATES.REVIEW, "review"), "review");
  assert.equal(pendingRole(noReview, NO_CHECKS, AI_STATES.MERGING, "dev"), "dev");
});
