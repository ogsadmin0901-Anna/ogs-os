// node:test — chạy: node --import tsx --test src/lib/agent/workflow-choice-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AI_STATES, AI_STATE_LIST } from "./pipeline";
import { NO_CHECKS } from "./run-checks-model";
import { BUILTIN_WORKFLOW_NAME, builtin, defaultSteps, effectiveWorkflow, insertStep, patchBuiltin, readStoredSteps, removeStep, replaceStep, type WorkflowSteps, type WorkflowType } from "./workflow-model";
import { workflowClaimBlock } from "./workflow-flow-model";
import {
  AGENT_PICKS,
  botPickDropsDoer,
  botPickDropsSafetyStep,
  BOT_PICK_STATES,
  NO_WORKFLOW_CHOICE,
  WORKFLOW_TEMPLATES,
  botWorkflowPick,
  copyName,
  defaultOwners,
  defaultWorkflowFor,
  humanChoiceToColumns,
  humanPickBlock,
  identityOf,
  parseBotPickBody,
  parseWorkflowMeta,
  reassignDefaults,
  resolveItemWorkflow,
  stepEnabledSubtaskWhere,
  stepEnabledWhere,
  stepsOfResolved,
  unlockedDisplay,
  workflowActivityText,
  type NamedWorkflow,
} from "./workflow-choice-model";

function wf(id: string, defaultFor: WorkflowType[] = [], patch: Partial<NamedWorkflow> = {}): NamedWorkflow {
  return { id, name: `QT ${id}`, whenToUse: "", defaultFor, archived: false, steps: defaultSteps(), ...patch };
}

const codeOff = (): WorkflowSteps => patchBuiltin(defaultSteps(), "code", { enabled: false });

// ---------- Hiệu lực ----------

test("hiệu lực: người chọn (khoá) > agent chọn > mặc định của loại > mặc định * > dựng sẵn", () => {
  const all = [wf("big", ["Story", "*"]), wf("small", ["Task"]), wf("bug", ["Bug"])];
  assert.deepEqual(resolveItemWorkflow(all, "Task", { workflowId: "bug", workflowLocked: true }), { workflow: all[2], source: "locked" });
  assert.deepEqual(resolveItemWorkflow(all, "Task", { workflowId: "bug", workflowLocked: false }), { workflow: all[2], source: "agent" });
  assert.deepEqual(resolveItemWorkflow(all, "Task", NO_WORKFLOW_CHOICE), { workflow: all[1], source: "type-default" });
  assert.deepEqual(resolveItemWorkflow(all, "Subtask", NO_WORKFLOW_CHOICE), { workflow: all[0], source: "other-default" });
  assert.deepEqual(resolveItemWorkflow([wf("x")], "Story", NO_WORKFLOW_CHOICE), { workflow: null, source: "builtin" });
  assert.deepEqual(resolveItemWorkflow([], "Story", NO_WORKFLOW_CHOICE), { workflow: null, source: "builtin" });
});

test("hiệu lực: chọn quy trình không còn → như chưa chọn; quy trình đã lưu trữ vẫn áp cho việc đã chọn nhưng không làm mặc định", () => {
  const archived = wf("old", ["Story"], { archived: true });
  const all = [archived, wf("big", ["*"])];
  assert.equal(resolveItemWorkflow(all, "Story", { workflowId: "gone", workflowLocked: true }).workflow?.id, "big");
  assert.equal(resolveItemWorkflow(all, "Story", { workflowId: "old", workflowLocked: true }).workflow?.id, "old");
  assert.equal(defaultWorkflowFor(all, "Story").workflow?.id, "big");
});

test("identity + steps: dựng sẵn = mặc định cũ, locked chỉ khi người chọn", () => {
  const all = [wf("a", ["Story"], { steps: codeOff() })];
  const locked = resolveItemWorkflow(all, "Bug", { workflowId: "a", workflowLocked: true });
  assert.deepEqual(identityOf(locked), { id: "a", name: "QT a", locked: true });
  assert.equal(identityOf(resolveItemWorkflow(all, "Story", NO_WORKFLOW_CHOICE)).locked, false);
  const fallback = resolveItemWorkflow(all, "Task", NO_WORKFLOW_CHOICE);
  assert.deepEqual(identityOf(fallback), { id: null, name: BUILTIN_WORKFLOW_NAME, locked: false });
  assert.deepEqual(stepsOfResolved(fallback), defaultSteps());
  assert.equal(builtin(stepsOfResolved(locked), "code").enabled, false);
});

test("task.workflow: giữ workType + steps như cũ, thêm id / name / locked; ô UI/UX / Tester người khoá vẫn thắng quy trình", () => {
  const steps: WorkflowSteps = patchBuiltin(defaultSteps(), "tester", { enabled: false });
  const r = resolveItemWorkflow([wf("q", [], { steps })], "Task", { workflowId: "q", workflowLocked: false });
  const out = effectiveWorkflow("Task", stepsOfResolved(r), { labels: [], checks: { ...NO_CHECKS, runTester: true, runTesterLocked: true } }, identityOf(r));
  assert.deepEqual(Object.keys(out), ["id", "name", "locked", "workType", "steps", "order"]);
  assert.equal(out.id, "q");
  assert.equal(out.name, "QT q");
  assert.equal(out.locked, false);
  assert.equal(out.workType, "Task");
  assert.equal(out.steps.tester.enabled, true);
  assert.deepEqual(Object.keys(out.steps.code), ["enabled", "instructions"]);
  // Không truyền identity → dựng sẵn.
  assert.equal(effectiveWorkflow("Task", defaultSteps(), { labels: [], checks: NO_CHECKS }).id, null);
});

test("chặn nhận việc ghi tên quy trình", () => {
  const r = resolveItemWorkflow([wf("nc", [], { name: "Không code", steps: codeOff() })], "Story", { workflowId: "nc", workflowLocked: true });
  const out = effectiveWorkflow("Story", stepsOfResolved(r), { labels: [], checks: NO_CHECKS }, identityOf(r));
  assert.match(workflowClaimBlock(out, null, AI_STATES.CODING) ?? "", /Quy trình "Không code" .*không có bước Agent Dev/);
});

// ---------- Mẫu + SQL ----------

test("4 quy trình mẫu: tên, mặc định (Story / Subtask / * = Tính năng lớn), bước tắt", () => {
  const byName = Object.fromEntries(WORKFLOW_TEMPLATES.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(byName), ["Tính năng lớn", "Việc nhỏ / sửa nhanh", "Bug gấp", "Không code"]);
  assert.deepEqual(byName["Tính năng lớn"].steps, defaultSteps());
  assert.deepEqual(byName["Tính năng lớn"].defaultFor, ["Story", "Subtask", "*"]);
  assert.equal(builtin(byName["Việc nhỏ / sửa nhanh"].steps, "uiux").mode, "off");
  assert.equal(builtin(byName["Việc nhỏ / sửa nhanh"].steps, "tester").enabled, false);
  assert.equal(builtin(byName["Bug gấp"].steps, "spec").enabled, false);
  assert.equal(builtin(byName["Không code"].steps, "code").enabled, false);
  assert.deepEqual(byName["Không code"].defaultFor, []);
  // Mỗi loại tối đa 1 mặc định.
  const types = WORKFLOW_TEMPLATES.flatMap((t) => t.defaultFor);
  assert.equal(new Set(types).size, types.length);
});

test("SQL bootstrap tạo sẵn đúng các mẫu (steps bản cũ đọc ra = mẫu bản 2 + defaultFor + Dùng khi)", () => {
  const sql = readFileSync(join(process.cwd(), "prisma/sql/agent-workflows.sql"), "utf8");
  assert.doesNotMatch(sql, /\bDROP\s+(TABLE|COLUMN)/i);
  for (const t of WORKFLOW_TEMPLATES) {
    assert.ok(sql.includes(`('${t.name}',`), t.name);
    assert.ok(sql.includes(`'${t.whenToUse}'`), `${t.name}: Dùng khi`);
    // SQL ghi bản cũ (7 khoá) — đọc ra phải đúng mẫu bản 2 (đúng thứ tự cũ, người làm mặc định).
    const at = sql.indexOf(`('${t.name}',`);
    const json = /'(\{"spec".*?\}\})'/.exec(sql.slice(at))?.[1] ?? "null";
    assert.deepEqual(readStoredSteps(JSON.parse(json)), t.steps, `${t.name}: steps`);
    const arr = t.defaultFor.length > 0 ? `ARRAY[${t.defaultFor.map((x) => `'${x}'`).join(", ")}]::VARCHAR(20)[]` : "ARRAY[]::VARCHAR(20)[]";
    assert.ok(sql.includes(arr), `${t.name}: defaultFor`);
  }
});

// ---------- Tên / Dùng khi / mặc định ----------

test("parseWorkflowMeta: gọn tên, giới hạn độ dài, loại hợp lệ theo thứ tự chuẩn", () => {
  assert.deepEqual(parseWorkflowMeta({ name: "  Bug   gấp ", whenToUse: " Dùng khi lỗi ", defaultFor: ["*", "Bug", "Bug"] }), {
    ok: true,
    value: { name: "Bug gấp", whenToUse: "Dùng khi lỗi", defaultFor: ["Bug", "*"] },
  });
  assert.deepEqual(parseWorkflowMeta({ name: "A" }), { ok: true, value: { name: "A", whenToUse: "", defaultFor: [] } });
  assert.equal(parseWorkflowMeta({ name: "  " }).ok, false);
  assert.equal(parseWorkflowMeta({ name: "x".repeat(81) }).ok, false);
  assert.equal(parseWorkflowMeta({ name: "x".repeat(80) }).ok, true);
  assert.equal(parseWorkflowMeta({ name: "A", whenToUse: "x".repeat(601) }).ok, false);
  assert.equal(parseWorkflowMeta({ name: "A", defaultFor: ["Epic"] }).ok, false);
  assert.equal(parseWorkflowMeta({ name: "A", defaultFor: "Story" }).ok, false);
  assert.equal(parseWorkflowMeta(null).ok, false);
});

test("mỗi loại 1 mặc định: nhận loại → quy trình khác đang giữ loại đó bị bỏ loại ấy", () => {
  const all = [wf("a", ["Story", "*"]), wf("b", ["Task"]), wf("c", ["Bug"])];
  assert.deepEqual(reassignDefaults(all, "c", ["Bug", "Story"]), [{ id: "a", defaultFor: ["*"] }]);
  assert.deepEqual(reassignDefaults(all, null, ["Task", "*"]), [
    { id: "a", defaultFor: ["Story"] },
    { id: "b", defaultFor: [] },
  ]);
  assert.deepEqual(reassignDefaults(all, "a", ["Story"]), []);
  assert.deepEqual(defaultOwners([...all, wf("z", ["Subtask"], { archived: true })]), {
    Story: { id: "a", name: "QT a" },
    "*": { id: "a", name: "QT a" },
    Task: { id: "b", name: "QT b" },
    Bug: { id: "c", name: "QT c" },
  });
});

test("copyName: không trùng tên đang có (không phân biệt hoa thường), vừa 80 ký tự", () => {
  assert.equal(copyName("Bug gấp", ["Bug gấp"]), "Bug gấp (bản sao)");
  assert.equal(copyName("Bug gấp", ["Bug gấp", "bug GẤP (bản sao)"]), "Bug gấp (bản sao 2)");
  assert.ok(copyName("x".repeat(80), []).length <= 80);
});

// ---------- Bot chọn ----------

test("bot chọn quy trình: chỉ khi người chưa khoá và việc chưa tới Soát code", () => {
  const free = { workflowId: null, workflowLocked: false };
  for (const s of BOT_PICK_STATES) assert.deepEqual(botWorkflowPick(free, "w1", s), { kind: "set" }, String(s));
  for (const s of AI_STATE_LIST.filter((x) => !BOT_PICK_STATES.includes(x))) {
    const out = botWorkflowPick(free, "w1", s);
    assert.equal(out.kind, "denied", s);
  }
  assert.equal(botWorkflowPick(free, "w1", AI_STATES.REVIEW).kind, "denied");
  assert.equal(botWorkflowPick(free, "w1", AI_STATES.NEEDS_HUMAN).kind, "denied");
  const locked = botWorkflowPick({ workflowId: "w2", workflowLocked: true }, "w1", AI_STATES.NEW);
  assert.equal(locked.kind, "denied");
  assert.match(locked.kind === "denied" ? locked.reason : "", /Người đã chọn/);
  assert.deepEqual(botWorkflowPick({ workflowId: "w1", workflowLocked: false }, "w1", AI_STATES.CODING), { kind: "unchanged" });
});

test("parseBotPickBody", () => {
  assert.deepEqual(parseBotPickBody({ workflowId: "abc123", reason: "  lỗi nhỏ " }), { ok: true, value: { workflowId: "abc123", reason: "lỗi nhỏ" } });
  assert.deepEqual(parseBotPickBody({ workflowId: "abc123" }), { ok: true, value: { workflowId: "abc123", reason: null } });
  assert.equal(parseBotPickBody({}).ok, false);
  assert.equal(parseBotPickBody({ workflowId: "" }).ok, false);
  assert.equal(parseBotPickBody({ workflowId: "a b" }).ok, false);
  assert.equal(parseBotPickBody({ workflowId: "a", reason: 3 }).ok, false);
  assert.equal(parseBotPickBody({ workflowId: "a", reason: "x".repeat(2001) }).ok, false);
  assert.equal(parseBotPickBody({ workflowId: "a", extra: 1 }).ok, false);
});

// ---------- Người chọn ----------

test("người chọn: Để agent chọn = bỏ khoá + xoá lựa chọn; chọn quy trình = khoá", () => {
  assert.deepEqual(humanChoiceToColumns(AGENT_PICKS), NO_WORKFLOW_CHOICE);
  assert.deepEqual(humanChoiceToColumns("w1"), { workflowId: "w1", workflowLocked: true });
});

test("chữ trên ô khi chưa khoá + lịch sử việc", () => {
  const all = [wf("a", ["Story"]), wf("b")];
  assert.equal(unlockedDisplay(resolveItemWorkflow(all, "Story", { workflowId: "b", workflowLocked: false }), "Agent PO"), "QT b · Agent PO chọn");
  assert.equal(unlockedDisplay(resolveItemWorkflow(all, "Story", NO_WORKFLOW_CHOICE), null), "Để agent chọn · đang theo QT a");
  assert.equal(unlockedDisplay(resolveItemWorkflow(all, "Bug", NO_WORKFLOW_CHOICE), null), `Để agent chọn · đang theo ${BUILTIN_WORKFLOW_NAME}`);
  assert.equal(workflowActivityText(null, false), "Để agent chọn");
  assert.equal(workflowActivityText("Bug gấp", true), "Bug gấp (người chọn)");
  assert.equal(workflowActivityText("Bug gấp", false, "lỗi nhỏ"), "Bug gấp — lỗi nhỏ");
  assert.equal(workflowActivityText("x", false, "y".repeat(600)).length, 500);
});

// ---------- Lọc việc theo bước ----------

test("lọc việc chưa nhận: mọi quy trình bật bước → không lọc", () => {
  assert.equal(stepEnabledWhere([wf("a", ["*"])], "code"), null);
  assert.equal(stepEnabledWhere([], "code"), null);
  assert.equal(stepEnabledSubtaskWhere([wf("a", ["*"])], "code"), null);
});

test("lọc việc chưa nhận: quy trình tắt bước → loại việc chọn quy trình đó; mặc định của loại tắt → loại đó trừ việc chọn quy trình bật", () => {
  const all = [wf("big", ["Story", "*"]), wf("nc", ["Task"], { steps: codeOff() })];
  assert.deepEqual(stepEnabledWhere(all, "code"), {
    AND: [
      { OR: [{ workflowId: null }, { workflowId: { notIn: ["nc"] } }] },
      { OR: [{ workflowId: { in: ["big"] } }, { NOT: { workItemType: { is: { name: { in: ["Task"], mode: "insensitive" } } } } }] },
    ],
  });
  // Chỉ có quy trình tắt bước nhưng không làm mặc định → chỉ bỏ việc đã chọn nó.
  assert.deepEqual(stepEnabledWhere([wf("big", ["*"]), wf("nc", [], { steps: codeOff() })], "code"), {
    OR: [{ workflowId: null }, { workflowId: { notIn: ["nc"] } }],
  });
  // Subtask: mặc định * tắt → chỉ subtask chọn quy trình bật.
  assert.deepEqual(stepEnabledSubtaskWhere([wf("nc", ["*"], { steps: codeOff() }), wf("big")], "code"), { workflowId: { in: ["big"] } });
  assert.deepEqual(stepEnabledSubtaskWhere([wf("big", ["*"]), wf("nc", [], { steps: codeOff() })], "code"), {
    OR: [{ workflowId: null }, { workflowId: { notIn: ["nc"] } }],
  });
});

test("agent không được tự chọn quy trình tắt Soát code / Người duyệt code đang bật (người chọn tay thì được)", () => {
  const on = defaultSteps();
  const noApprove = patchBuiltin(on, "approve", { enabled: false });
  const noReview = patchBuiltin(on, "review", { enabled: false });
  const noTester = patchBuiltin(on, "tester", { enabled: false });
  const enabled = (s: WorkflowSteps) => ({ review: builtin(s, "review").enabled, approve: builtin(s, "approve").enabled });
  assert.equal(botPickDropsSafetyStep(enabled(on), noApprove), "approve");
  assert.equal(botPickDropsSafetyStep(enabled(on), noReview), "review");
  assert.equal(botPickDropsSafetyStep(enabled(on), noTester), null, "bỏ Tester / UI-UX vẫn được");
  assert.equal(botPickDropsSafetyStep(enabled(noApprove), noApprove), null, "quy trình hiện tại đã tắt (người chọn) → không chặn");
  // Quy trình bản 2: bước tự thêm KHÔNG thay được Soát code / Người duyệt code.
  const withHuman = insertStep(noApprove, 6, { id: "c_dupe01", kind: "human", title: "Người duyệt khác", enabled: true, instructions: "", doer: { personId: null } });
  assert.equal(botPickDropsSafetyStep(enabled(on), withHuman), "approve");
});

test("vá bảo mật: người không đổi được quy trình khi việc đang chờ duyệt code / đang gộp / ở bước tự thêm", () => {
  assert.match(humanPickBlock(AI_STATES.CODE_REVIEW, null) ?? "", /chờ duyệt code/);
  assert.match(humanPickBlock(AI_STATES.MERGING, null) ?? "", /chờ duyệt code/);
  assert.match(humanPickBlock(AI_STATES.HUMAN_STEP, "Người test tay") ?? "", /bước "Người test tay"/);
  assert.match(humanPickBlock(AI_STATES.AGENT_STEP, null) ?? "", /bước "tự thêm"/);
  for (const s of [null, AI_STATES.NEW, AI_STATES.CODING, AI_STATES.REVIEW, AI_STATES.DONE, AI_STATES.NEEDS_HUMAN]) assert.equal(humanPickBlock(s, null), null, String(s));
});

test("vá bảo mật: người không đổi quy trình khi việc Cần người mà kẹt từ chờ duyệt code / đang gộp / bước tự thêm", () => {
  assert.match(humanPickBlock(AI_STATES.NEEDS_HUMAN, null, AI_STATES.CODE_REVIEW) ?? "", /kẹt lúc việc đang chờ duyệt code/);
  assert.match(humanPickBlock(AI_STATES.NEEDS_HUMAN, null, AI_STATES.MERGING) ?? "", /chờ duyệt code/);
  assert.match(humanPickBlock(AI_STATES.NEEDS_HUMAN, "Deploy dev", AI_STATES.HUMAN_STEP) ?? "", /bước "Deploy dev"/);
  assert.match(humanPickBlock(AI_STATES.NEEDS_HUMAN, null, AI_STATES.AGENT_STEP) ?? "", /bước "tự thêm"/);
  assert.equal(humanPickBlock(AI_STATES.NEEDS_HUMAN, null, AI_STATES.CODING), null);
  assert.equal(humanPickBlock(AI_STATES.NEEDS_HUMAN, null, null), null);
});

test("vá bảo mật: agent không tự chọn quy trình đổi người duyệt được chỉ định / bỏ bước người đang bật", () => {
  const person = (id: string, personId: string | null) => ({ id, kind: "human" as const, title: "Deploy dev", enabled: true, instructions: "", doer: { personId } });
  const withApprover = replaceStep(defaultSteps(), "approve", { id: "approve", enabled: true, instructions: "", doer: { personId: "u_binh" } });
  assert.equal(botPickDropsDoer(defaultSteps(), defaultSteps()), null);
  assert.equal(botPickDropsDoer(withApprover, withApprover), null);
  assert.equal(botPickDropsDoer(withApprover, defaultSteps()), "Người duyệt code", "bỏ người duyệt chỉ định");
  assert.equal(botPickDropsDoer(defaultSteps(), withApprover), "Người duyệt code", "đặt người duyệt khác");
  const withHuman = insertStep(defaultSteps(), 7, person("c_dep01", null));
  assert.equal(botPickDropsDoer(withHuman, defaultSteps()), "Deploy dev", "bỏ bước người");
  assert.equal(botPickDropsDoer(withHuman, replaceStep(withHuman, "c_dep01", { ...person("c_dep01", null), enabled: false })), "Deploy dev");
  assert.equal(botPickDropsDoer(withHuman, replaceStep(withHuman, "c_dep01", person("c_dep01", "u_an"))), "Deploy dev", "đổi người làm");
  assert.equal(botPickDropsDoer(withHuman, replaceStep(withHuman, "c_dep01", { id: "c_dep01", kind: "agent", title: "Deploy dev", enabled: true, instructions: "", doer: { role: "tester", botId: null } })), "Deploy dev", "đổi loại cùng id");
  assert.equal(botPickDropsDoer(withHuman, withHuman), null);
  // Thêm bước người mới ở quy trình đích: không bỏ gì → được (chặt hơn).
  assert.equal(botPickDropsDoer(defaultSteps(), withHuman), null);
  assert.equal(botPickDropsDoer(withHuman, removeStep(insertStep(withHuman, 2, person("c_more01", null)), "c_more01")), null);
});
