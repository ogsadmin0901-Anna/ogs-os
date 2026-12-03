// node:test — chạy: npx tsx --test src/lib/agent/workflow-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_CHECKS, type RunChecks } from "./run-checks-model";
import {
  CUSTOM_STEPS_MAX,
  INSTRUCTIONS_MAX,
  WORKFLOW_STEP_KEYS,
  adminOnlyDoerChanges,
  builtin,
  canInsertAfter,
  changedPersonSteps,
  configuredOrder,
  defaultSteps,
  doerProblem,
  droppedCustomSteps,
  effectiveWorkflow,
  insertStep,
  isAfterMerge,
  isDefaultSteps,
  legacyStepsRecord,
  moveStep,
  newCustomStepId,
  parseWorkflowSteps,
  parseWorkflowType,
  patchBuiltin,
  readStoredSteps,
  removeStep,
  replaceStep,
  stepDoerText,
  stepsChangeNote,
  stepsSummary,
  typeNamesFor,
  workflowTypeOf,
  type BuiltinStep,
  type DoerDirectory,
  type EffectiveWorkflow,
  type WorkflowStepEntry,
  type WorkflowStepKey,
  type WorkflowSteps,
} from "./workflow-model";

/** Quy trình mặc định, đổi vài bước dựng sẵn. */
function steps(patch: Partial<Record<WorkflowStepKey, Partial<Omit<BuiltinStep, "id">>>> = {}): WorkflowSteps {
  return WORKFLOW_STEP_KEYS.reduce((s, key) => (patch[key] ? patchBuiltin(s, key, patch[key]) : s), defaultSteps());
}

const off = { enabled: false } as const;
const offCheck = { enabled: false, mode: "off" } as const;

function wf(patch: Parameters<typeof steps>[0] = {}, item: { labels?: string[]; checks?: Partial<RunChecks> } = {}): EffectiveWorkflow {
  return effectiveWorkflow("Story", steps(patch), { labels: item.labels ?? ["giao-dien"], checks: { ...NO_CHECKS, ...item.checks } });
}

const agentStep = (id: string, title: string, patch: Partial<WorkflowStepEntry> = {}): WorkflowStepEntry => ({
  id,
  kind: "agent",
  title,
  enabled: true,
  instructions: "",
  doer: { role: "uiux", botId: null },
  ...patch,
});
const humanStep = (id: string, title: string, patch: Partial<WorkflowStepEntry> = {}): WorkflowStepEntry => ({
  id,
  kind: "human",
  title,
  enabled: true,
  instructions: "",
  doer: { personId: null },
  ...patch,
});
const idsOf = (s: WorkflowSteps) => s.list.map((e) => e.id);

/** Quy trình ví dụ của spec: Tester → Review → bước agent → UI/UX → duyệt → gộp → Deploy dev (người). */
function sample(): WorkflowSteps {
  const d = defaultSteps();
  const at = (k: string) => d.list.find((e) => e.id === k) as WorkflowStepEntry;
  return {
    v: 2,
    list: [
      at("spec"),
      at("code"),
      at("tester"),
      { ...at("review"), doer: { botId: "u_bot_review2" } },
      agentStep("c_k3x9", "Marketing duyệt nội dung"),
      at("uiux"),
      { ...at("approve"), doer: { personId: "u_binh" } },
      at("merge"),
      humanStep("c_p2m1", "Deploy dev"),
    ],
  };
}

// ---------- Loại việc ----------

test("loại việc: Story / User Story / Task / Bug / Subtask, còn lại → Mặc định (*)", () => {
  assert.equal(workflowTypeOf("Story", false), "Story");
  assert.equal(workflowTypeOf("user story", false), "Story");
  assert.equal(workflowTypeOf(" TASK ", false), "Task");
  assert.equal(workflowTypeOf("Bug", false), "Bug");
  assert.equal(workflowTypeOf("Epic", false), "*");
  assert.equal(workflowTypeOf(null, false), "*");
  assert.equal(workflowTypeOf("Bug", true), "Subtask");
  assert.equal(workflowTypeOf(null, true), "Subtask");
});

test("parseWorkflowType: chỉ 5 giá trị", () => {
  for (const t of ["Story", "Task", "Bug", "Subtask", "*"]) assert.equal(parseWorkflowType(t), t);
  for (const t of ["story", "Epic", "", null, 3]) assert.equal(parseWorkflowType(t), null);
});

test("typeNamesFor: tên loại việc khớp (không phân biệt hoa thường ở truy vấn)", () => {
  assert.deepEqual(typeNamesFor("Story"), ["Story", "User Story"]);
  assert.deepEqual(typeNamesFor("Bug"), ["Bug"]);
});

// ---------- Mặc định + bản 2 ----------

test("mặc định: bản 2, 7 bước dựng sẵn đúng thứ tự cũ, mọi bước bật, uiux / tester = po, người làm mặc định", () => {
  const d = defaultSteps();
  assert.equal(d.v, 2);
  assert.deepEqual(idsOf(d), [...WORKFLOW_STEP_KEYS]);
  for (const key of WORKFLOW_STEP_KEYS) {
    assert.equal(builtin(d, key).enabled, true, key);
    assert.equal(builtin(d, key).instructions, "", key);
  }
  assert.equal(builtin(d, "uiux").mode, "po");
  assert.equal(builtin(d, "tester").mode, "po");
  assert.equal(builtin(d, "spec").mode, undefined);
  assert.deepEqual(builtin(d, "review").doer, { botId: null });
  assert.deepEqual(builtin(d, "approve").doer, { personId: null });
  assert.equal(builtin(d, "merge").doer, undefined);
  assert.equal(isDefaultSteps(d), true);
  assert.equal(isDefaultSteps(steps({ review: { instructions: "x" } })), false);
});

test("đọc bản cũ (7 khoá) → bản 2 đúng thứ tự cũ + người làm mặc định; lưu rồi đọc lại không đổi", () => {
  const legacy = {
    spec: { enabled: true, instructions: "Viết ngắn" },
    code: { enabled: true, instructions: "" },
    review: { enabled: false, instructions: "" },
    uiux: { enabled: true, mode: "on", instructions: "" },
    tester: { enabled: false, mode: "off", instructions: "" },
    approve: { enabled: true, instructions: "" },
    merge: { enabled: true, instructions: "gộp" },
  };
  const read = readStoredSteps(legacy);
  assert.deepEqual(idsOf(read), [...WORKFLOW_STEP_KEYS]);
  assert.equal(builtin(read, "spec").instructions, "Viết ngắn");
  assert.equal(builtin(read, "review").enabled, false);
  assert.deepEqual(builtin(read, "review").doer, { botId: null });
  assert.deepEqual(builtin(read, "approve").doer, { personId: null });
  assert.equal(builtin(read, "uiux").mode, "on");
  // Lưu (JSON) rồi đọc lại → y nguyên; parse chặt bản 2 cũng y nguyên.
  const roundTrip = readStoredSteps(JSON.parse(JSON.stringify(read)));
  assert.deepEqual(roundTrip, read);
  const strict = parseWorkflowSteps(JSON.parse(JSON.stringify(read)));
  assert.equal(strict.ok, true);
  if (strict.ok) assert.deepEqual(strict.steps, read);
  // Bản cũ qua parse chặt cũng thành bản 2.
  const strictLegacy = parseWorkflowSteps(legacy);
  assert.equal(strictLegacy.ok, true);
  if (strictLegacy.ok) assert.deepEqual(strictLegacy.steps, read);
  // Bản 7 bước kiểu cũ cho bộ chạy cũ.
  assert.deepEqual(legacyStepsRecord(read), legacy);
});

test("đọc bản đã lưu dễ dãi: bước hỏng / thiếu → mặc định của bước đó, không lỗi", () => {
  const stored = readStoredSteps({ review: { enabled: false, instructions: "x" }, uiux: { enabled: "?" }, junk: 1 });
  assert.deepEqual(builtin(stored, "review"), { id: "review", enabled: false, instructions: "x", doer: { botId: null } });
  assert.deepEqual(builtin(stored, "uiux"), builtin(defaultSteps(), "uiux"));
  assert.deepEqual(readStoredSteps(null), defaultSteps());
  assert.deepEqual(readStoredSteps("nope"), defaultSteps());
  // Bản 2 hỏng thứ tự (sửa tay) → sửa lại: spec, code đầu; bước agent sau gộp dời vào trước gộp; bước dựng sẵn thiếu thêm lại.
  const broken = readStoredSteps({ v: 2, list: [{ id: "code", enabled: true, instructions: "" }, { id: "merge", enabled: true, instructions: "" }, agentStep("c_aaaa", "Kiểm thêm"), humanStep("c_bbbb", "Deploy dev"), { bad: 1 }] });
  assert.deepEqual(idsOf(broken), ["spec", "code", "c_aaaa", "review", "uiux", "tester", "approve", "merge", "c_bbbb"]);
});

test("parse bản 2: quy trình ví dụ hợp lệ, bỏ khoảng trắng thừa, giữ thứ tự + người làm", () => {
  const raw = sample();
  const r = parseWorkflowSteps({ ...raw, list: raw.list.map((e) => (e.id === "c_k3x9" ? { ...e, title: "  Marketing   duyệt nội dung ", instructions: "  x " } : e)) });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(idsOf(r.steps), idsOf(raw));
  const custom = r.steps.list.find((e) => e.id === "c_k3x9");
  assert.equal(custom?.title, "Marketing duyệt nội dung");
  assert.equal(custom?.instructions, "x");
  assert.deepEqual(builtin(r.steps, "approve").doer, { personId: "u_binh" });
  assert.deepEqual(builtin(r.steps, "review").doer, { botId: "u_bot_review2" });
});

test("parse: lỗi bản cũ — thiếu bước, khoá lạ, sai kiểu, mode sai chỗ / mâu thuẫn, hướng dẫn quá 4000 ký tự", () => {
  const d = legacyStepsRecord(defaultSteps());
  const { merge: _m, ...noMerge } = d;
  void _m;
  const bad: unknown[] = [
    null,
    [],
    "x",
    { ...d, extra: { enabled: true, instructions: "" } },
    noMerge,
    { ...d, spec: { enabled: "yes", instructions: "" } },
    { ...d, spec: { enabled: true, instructions: 3 } },
    { ...d, spec: { enabled: true } },
    { ...d, spec: { enabled: true, instructions: "", mode: "on" } },
    { ...d, uiux: { enabled: true, mode: "maybe", instructions: "" } },
    { ...d, uiux: { enabled: true, mode: "off", instructions: "" } },
    { ...d, review: { enabled: true, instructions: "a".repeat(INSTRUCTIONS_MAX + 1) } },
  ];
  for (const raw of bad) assert.equal(parseWorkflowSteps(raw).ok, false, JSON.stringify(raw)?.slice(0, 80));
  assert.equal(parseWorkflowSteps({ ...d, review: { enabled: true, instructions: ` ${"a".repeat(INSTRUCTIONS_MAX)} ` } }).ok, true);
});

/** Lỗi khi parse `list` (sửa từ quy trình ví dụ). */
function errorOf(list: WorkflowStepEntry[] | unknown[]): string {
  const r = parseWorkflowSteps({ v: 2, list });
  return r.ok ? "" : r.error;
}

test("luật 3.2: đủ 7 bước dựng sẵn, mỗi bước 1 lần", () => {
  const list = sample().list;
  assert.match(errorOf(list.filter((e) => e.id !== "review")), /Thiếu bước "Soát code"/);
  assert.match(errorOf([...list.slice(0, 3), list.find((e) => e.id === "uiux") as WorkflowStepEntry, ...list.slice(3)]), /có 2 lần/);
});

test("luật 3.2: tối đa 8 bước tự thêm, tổng ≤ 15", () => {
  const base = defaultSteps().list;
  const many = (n: number) => Array.from({ length: n }, (_, i) => agentStep(`c_x${String(i).padStart(3, "0")}`, `Bước ${i}`));
  const at = base.findIndex((e) => e.id === "approve");
  assert.equal(errorOf([...base.slice(0, at), ...many(CUSTOM_STEPS_MAX), ...base.slice(at)]), "");
  assert.match(errorOf([...base.slice(0, at), ...many(CUSTOM_STEPS_MAX + 1), ...base.slice(at)]), /Tối đa 8 bước tự thêm/);
});

test("luật 3.2: spec đầu, code thứ 2; sau gộp chỉ bước người; bước agent chỉ trước gộp", () => {
  const list = sample().list;
  const swap = [list[1], list[0], ...list.slice(2)];
  assert.match(errorOf(swap), /phải là bước đầu/);
  assert.match(errorOf([list[0], humanStep("c_zzzz", "Trước code"), ...list.slice(1)]), /phải là bước đầu/);
  // Bước agent sau gộp → lỗi.
  assert.match(errorOf([...list, agentStep("c_after", "Agent sau gộp")]), /phải nằm trước "Gộp code"/);
  // Bước dựng sẵn sau gộp → lỗi.
  const reviewAfter = [...list.filter((e) => e.id !== "review"), list.find((e) => e.id === "review") as WorkflowStepEntry];
  assert.match(errorOf(reviewAfter), /phải nằm trước "Gộp code"/);
  // Bước người trước gộp (vd "Người test tay" trong khúc kiểm) được.
  assert.equal(errorOf([...list.slice(0, 3), humanStep("c_test", "Người test tay"), ...list.slice(3)]), "");
});

test("luật 3.2: tên bước 1–60 ký tự, không trùng (không phân biệt hoa thường) với nhau / bước dựng sẵn; kiểu agent đúng", () => {
  const list = sample().list;
  const withStep = (e: WorkflowStepEntry | Record<string, unknown>) => [...list.slice(0, 3), e, ...list.slice(3)];
  assert.match(errorOf(withStep(humanStep("c_tt01", "  "))), /cần có tên/);
  assert.match(errorOf(withStep(humanStep("c_tt01", "a".repeat(61)))), /tối đa 60 ký tự/);
  assert.match(errorOf(withStep(humanStep("c_tt01", "deploy DEV"))), /Đã có bước tên/);
  assert.match(errorOf(withStep(humanStep("c_tt01", "soát CODE"))), /Đã có bước tên/);
  assert.match(errorOf(withStep(agentStep("c_tt01", "Kiểm thêm", { doer: { role: "dev" as never, botId: null } }))), /chọn kiểu agent/);
  assert.match(errorOf(withStep({ ...humanStep("c_tt01", "X"), kind: "robot" })), /chọn ai làm/);
  // Id bước tự thêm sai khuôn / trường lạ.
  assert.match(errorOf(withStep(humanStep("x_1", "X"))), /không hợp lệ/);
  assert.match(errorOf(withStep({ ...humanStep("c_tt01", "X"), mode: "on" })), /trường lạ/);
  // Spec / code / merge không đổi người làm; review không nhận personId.
  assert.match(errorOf(list.map((e) => (e.id === "merge" ? { ...e, doer: { botId: "u1" } } : e))), /không đổi được người làm/);
  assert.match(errorOf(list.map((e) => (e.id === "review" ? { ...e, doer: { personId: "u1" } } : e))), /trường lạ/);
});

// ---------- Người làm ----------

const DIR: DoerDirectory = {
  bots: new Map([
    ["u_bot_review2", { name: "bot-review-2", role: "review" }],
    ["u_bot_uiux", { name: "bot-uiux", role: "uiux" }],
  ]),
  people: new Map([["u_binh", { name: "Bình" }], ["u_an", { name: "An" }]]),
};

test("doerProblem: bot đúng vai đang hoạt động, người thật chưa khoá; người làm không đổi thì không kiểm lại", () => {
  const s = sample();
  assert.equal(doerProblem(defaultSteps(), s, DIR), null);
  // Bot sai vai.
  const wrongRole = replaceStep(s, "review", { ...builtin(s, "review"), doer: { botId: "u_bot_uiux" } });
  assert.match(doerProblem(s, wrongRole, DIR) ?? "", /không phải Agent Review/);
  // Bot không còn hoạt động.
  const gone = replaceStep(s, "c_k3x9", agentStep("c_k3x9", "Marketing duyệt nội dung", { doer: { role: "uiux", botId: "u_gone" } }));
  assert.match(doerProblem(s, gone, DIR) ?? "", /không còn hoạt động/);
  // Người đã khoá.
  const locked = replaceStep(s, "c_p2m1", humanStep("c_p2m1", "Deploy dev", { doer: { personId: "u_locked" } }));
  assert.match(doerProblem(s, locked, DIR) ?? "", /đã khoá/);
  // Người được chọn từ trước rồi bị khoá: sửa phần khác vẫn lưu được.
  const before = replaceStep(s, "c_p2m1", humanStep("c_p2m1", "Deploy dev", { doer: { personId: "u_locked" } }));
  const edited = replaceStep(before, "spec", { ...builtin(before, "spec"), instructions: "mới" });
  assert.equal(doerProblem(before, edited, DIR), null);
  // Đổi kiểu agent mà giữ bot cũ (bot không đúng vai mới) → lỗi.
  const withBot = replaceStep(s, "c_k3x9", agentStep("c_k3x9", "Marketing duyệt nội dung", { doer: { role: "uiux", botId: "u_bot_uiux" } }));
  const roleChanged = replaceStep(withBot, "c_k3x9", agentStep("c_k3x9", "Marketing duyệt nội dung", { doer: { role: "tester", botId: "u_bot_uiux" } }));
  assert.match(doerProblem(withBot, roleChanged, DIR) ?? "", /không phải Agent Tester/);
});

test("Q2 adminOnlyDoerChanges: đổi personId của Người duyệt code / bước người tự thêm — chỉ admin", () => {
  const s = sample();
  assert.deepEqual(adminOnlyDoerChanges(s, s), []);
  // Đổi bot, thêm bước agent, sửa hướng dẫn, đổi thứ tự → không cần admin.
  const memberEdit = moveStep(replaceStep(s, "review", { ...builtin(s, "review"), doer: { botId: null }, instructions: "x" }), "c_k3x9", -1);
  assert.deepEqual(adminOnlyDoerChanges(s, memberEdit), []);
  // Đổi người duyệt.
  assert.deepEqual(adminOnlyDoerChanges(s, replaceStep(s, "approve", { ...builtin(s, "approve"), doer: { personId: "u_an" } })), ["Người duyệt code"]);
  // Bỏ người duyệt về "Người phụ trách việc".
  assert.deepEqual(adminOnlyDoerChanges(s, replaceStep(s, "approve", { ...builtin(s, "approve"), doer: { personId: null } })), ["Người duyệt code"]);
  // Bước người mới có người được chỉ định.
  const added = insertStep(s, 3, humanStep("c_new1", "Người test tay", { doer: { personId: "u_an" } }));
  assert.deepEqual(adminOnlyDoerChanges(s, added), ["Người test tay"]);
  // Bước người mới để trống (người phụ trách việc) → không cần admin.
  assert.deepEqual(adminOnlyDoerChanges(s, insertStep(s, 3, humanStep("c_new1", "Người test tay"))), []);
  // Bản đầu (chưa có bản lưu) đặt người → admin.
  assert.deepEqual(adminOnlyDoerChanges(null, s), ["Người duyệt code"]);
});

test("Q2 (vá bảo mật): xoá / tắt bước người đang chỉ định người, hoặc tắt Người duyệt code đang chỉ định → chỉ admin", () => {
  const s = replaceStep(sample(), "c_p2m1", humanStep("c_p2m1", "Deploy dev", { doer: { personId: "u_an" } }));
  assert.deepEqual(adminOnlyDoerChanges(s, removeStep(s, "c_p2m1")), ["Deploy dev"]);
  assert.deepEqual(adminOnlyDoerChanges(s, replaceStep(s, "c_p2m1", { ...humanStep("c_p2m1", "Deploy dev", { doer: { personId: "u_an" } }), enabled: false })), ["Deploy dev"]);
  assert.deepEqual(adminOnlyDoerChanges(s, patchBuiltin(s, "approve", { enabled: false })), ["Người duyệt code"]);
  // Bước người KHÔNG chỉ định ai: xoá / tắt thoải mái.
  const plain = sample();
  assert.deepEqual(adminOnlyDoerChanges(plain, removeStep(plain, "c_p2m1")), []);
  // Tắt Người duyệt code khi không chỉ định ai → không cần admin (hộp cảnh báo ở giao diện).
  assert.deepEqual(adminOnlyDoerChanges(defaultSteps(), patchBuiltin(defaultSteps(), "approve", { enabled: false })), []);
});

test("Q2 (vá bảo mật): đổi loại bước tự thêm dưới cùng id (người → agent) không lọt — tính là bỏ người được chỉ định", () => {
  const s = replaceStep(sample(), "c_p2m1", humanStep("c_p2m1", "Deploy dev", { doer: { personId: "u_an" } }));
  const asAgent = replaceStep(s, "c_p2m1", agentStep("c_p2m1", "Deploy dev"));
  assert.deepEqual(adminOnlyDoerChanges(s, asAgent), ["Deploy dev"]);
  // Bước đổi loại cũng là bước "bị bỏ" để đẩy việc đang đứng ở đó.
  assert.deepEqual(droppedCustomSteps(s, asAgent).map((e) => e.id), ["c_p2m1"]);
});

test("đổi người làm bước người → danh sách bước cần báo lại; bước tự thêm bị xoá / tắt", () => {
  const s = sample();
  const changed = replaceStep(s, "c_p2m1", humanStep("c_p2m1", "Deploy dev", { doer: { personId: "u_an" } }));
  assert.deepEqual(changedPersonSteps(s, changed), ["c_p2m1"]);
  assert.deepEqual(changedPersonSteps(s, s), []);
  assert.deepEqual(droppedCustomSteps(s, removeStep(s, "c_k3x9")).map((e) => e.id), ["c_k3x9"]);
  assert.deepEqual(droppedCustomSteps(s, replaceStep(s, "c_k3x9", agentStep("c_k3x9", "Marketing duyệt nội dung", { enabled: false }))).map((e) => e.id), ["c_k3x9"]);
  assert.deepEqual(droppedCustomSteps(s, s), []);
});

// ---------- Sửa thứ tự / thêm / xoá ----------

test("Lùi / Tiến: chỉ trong khúc, spec / code / merge đứng yên", () => {
  const s = sample();
  assert.deepEqual(idsOf(moveStep(s, "c_k3x9", -1)).slice(2, 6), ["tester", "c_k3x9", "review", "uiux"]);
  assert.equal(moveStep(s, "tester", -1), s, "không lùi qua Code");
  assert.equal(moveStep(s, "approve", 1), s, "không tiến qua Gộp code");
  assert.equal(moveStep(s, "merge", 1), s, "Gộp code đứng yên");
  assert.equal(moveStep(s, "c_p2m1", -1), s, "bước sau gộp không lùi qua Gộp code");
  assert.equal(moveStep(s, "nope", 1), s);
});

test("thêm / xoá bước: chỗ thêm được, bước dựng sẵn không xoá được, id mới không trùng", () => {
  const s = sample();
  assert.equal(canInsertAfter(s, 0), false, "không thêm giữa Viết yêu cầu và Code");
  assert.equal(canInsertAfter(s, 1), true);
  assert.equal(isAfterMerge(s, idsOf(s).indexOf("merge") + 1), true);
  assert.equal(isAfterMerge(s, 3), false);
  assert.deepEqual(idsOf(removeStep(s, "review")), idsOf(s));
  assert.equal(removeStep(s, "c_k3x9").list.length, s.list.length - 1);
  const seq = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  let i = 0;
  const id = newCustomStepId(insertStep(s, 2, humanStep("c_aaaaaa", "A")), () => seq[i++]);
  assert.equal(id, "c_ssssss");
  assert.match(newCustomStepId(s), /^c_[a-z0-9]{6}$/);
});

test("chữ Ai làm trên thẻ bước", () => {
  const s = sample();
  const names = { u_bot_review2: "bot-review-2", u_binh: "Bình" };
  const text = (id: string) => stepDoerText(s.list.find((e) => e.id === id) as WorkflowStepEntry, names);
  assert.equal(text("review"), "Agent Review · bot-review-2");
  assert.equal(text("uiux"), "Agent UI/UX");
  assert.equal(text("approve"), "Chờ Bình");
  assert.equal(text("c_k3x9"), "Agent UI/UX");
  assert.equal(text("c_p2m1"), "Chờ người phụ trách việc");
  assert.equal(text("spec"), "Agent PO");
  assert.equal(stepDoerText(builtin(defaultSteps(), "approve"), {}), "Người phụ trách");
});

// ---------- Hiệu lực trên 1 việc ----------

test("hiệu lực: các bước thường theo quy trình, kèm hướng dẫn; order theo thứ tự + người làm", () => {
  const w = wf({ spec: { enabled: false, instructions: "bỏ" }, merge: { instructions: "gộp nhanh" } });
  assert.equal(w.workType, "Story");
  assert.deepEqual(w.steps.spec, { enabled: false, instructions: "bỏ" });
  assert.deepEqual(w.steps.merge, { enabled: true, instructions: "gộp nhanh" });
  const s = effectiveWorkflow("Story", sample(), { labels: [], checks: NO_CHECKS });
  assert.deepEqual(s.order.map((o) => o.id), idsOf(sample()));
  assert.deepEqual(s.order.find((o) => o.id === "c_k3x9"), {
    id: "c_k3x9",
    kind: "agent",
    title: "Marketing duyệt nội dung",
    enabled: true,
    instructions: "",
    doer: { role: "uiux", botId: null },
  });
  assert.deepEqual(s.order.find((o) => o.id === "review")?.doer, { role: "review", botId: "u_bot_review2" });
  assert.deepEqual(s.order.find((o) => o.id === "approve")?.doer, { personId: "u_binh" });
  assert.deepEqual(s.order.find((o) => o.id === "spec")?.doer, {});
  // uiux "để agent chọn", việc không có giao diện → tắt ở cả steps lẫn order.
  assert.equal(s.steps.uiux.enabled, false);
  assert.equal(s.order.find((o) => o.id === "uiux")?.enabled, false);
  assert.deepEqual(configuredOrder(sample()).find((o) => o.id === "uiux")?.enabled, true);
});

test("hiệu lực UI/UX: người khoá > quy trình on/off > agent chọn > nhãn giao-dien", () => {
  assert.equal(wf({ uiux: offCheck }, { checks: { runUiux: true, runUiuxLocked: true } }).steps.uiux.enabled, true);
  assert.equal(wf({ uiux: { mode: "on" } }, { checks: { runUiux: false, runUiuxLocked: true } }).steps.uiux.enabled, false);
  assert.equal(wf({ uiux: { mode: "on" } }, { labels: [], checks: { runUiux: false } }).steps.uiux.enabled, true);
  assert.equal(wf({ uiux: offCheck }, { checks: { runUiux: true } }).steps.uiux.enabled, false);
  assert.equal(wf({}, { labels: [], checks: { runUiux: true } }).steps.uiux.enabled, true);
  assert.equal(wf({}, { labels: ["giao-dien"], checks: { runUiux: false } }).steps.uiux.enabled, false);
  assert.equal(wf({}, { labels: ["giao-dien"] }).steps.uiux.enabled, true);
  assert.equal(wf({}, { labels: ["backend"] }).steps.uiux.enabled, false);
});

test("hiệu lực Tester: người khoá > quy trình > agent chọn > mặc định chạy", () => {
  assert.equal(wf({ tester: offCheck }, { checks: { runTester: true, runTesterLocked: true } }).steps.tester.enabled, true);
  assert.equal(wf({ tester: { mode: "on" } }, { checks: { runTester: false } }).steps.tester.enabled, true);
  assert.equal(wf({}, { checks: { runTester: false } }).steps.tester.enabled, false);
  assert.equal(wf({}).steps.tester.enabled, true);
});

// ---------- Tóm tắt / lịch sử ----------

test("tóm tắt quy trình cho lịch sử: bước tắt, luôn chạy, bước tự thêm, số bước có hướng dẫn", () => {
  assert.equal(stepsSummary(defaultSteps()), "Như mặc định");
  assert.equal(
    stepsSummary(steps({ review: off, uiux: { mode: "on" }, tester: offCheck, merge: { instructions: "x" } })),
    "Tắt: Soát code, Kiểm thử · Luôn chạy: Kiểm giao diện · 1 bước có hướng dẫn",
  );
  assert.equal(stepsSummary(sample()), "2 bước tự thêm");
});

test("ghi chú lịch sử tự động: Thêm / Xoá / Đổi thứ tự / Đổi người làm", () => {
  const d = defaultSteps();
  const s = sample();
  assert.equal(stepsChangeNote(d, d), null);
  assert.equal(stepsChangeNote(d, s), "Thêm: Marketing duyệt nội dung, Deploy dev · Đổi thứ tự · Đổi người làm: Soát code, Người duyệt code");
  assert.equal(stepsChangeNote(s, removeStep(s, "c_p2m1")), "Xoá: Deploy dev");
});
