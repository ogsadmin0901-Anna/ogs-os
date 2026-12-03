// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/intake.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableIntakeActions,
  deliveryWriteBlocker,
  INTAKE_DECISIONS,
  INTAKE_TRANSITIONS,
  intakeTransitionBlocker,
  isPendingIntake,
  parseDiscoverySection,
  undoIntakeDecision,
  WORK_ITEM_INTAKES,
  type SendBackCheck,
  type WorkItemIntake,
} from "./intake";
import { intakeDecisionSchema } from "./validations/intake";
import { isDeferred, isUndecided, stageOf } from "./work-item-stage";

const row = (intake: WorkItemIntake): SendBackCheck => ({
  intake, status: "TODO", sprintId: null, releaseId: null, typeName: "Story", spaceType: "SCRUM",
});
const decisionsOf = (intake: WorkItemIntake) => availableIntakeActions(row(intake), true).map((a) => a.decision);

test("Cần quyết định ↔ Tiếp theo ↔ Để sau theo thứ tự nào cũng được; cả 3 → Làm ngay / Không làm", () => {
  assert.deepEqual(decisionsOf("PROPOSED"), ["ACCEPT", "PLAN_NEXT", "PLAN_LATER", "DECLINE"]);
  assert.deepEqual(decisionsOf("NEXT"), ["ACCEPT", "PLAN_LATER", "UNPLAN", "DECLINE"]);
  assert.deepEqual(decisionsOf("LATER"), ["ACCEPT", "PLAN_NEXT", "UNPLAN", "DECLINE"]);
  assert.deepEqual(decisionsOf("DECLINED"), ["REOPEN"]);
  assert.deepEqual(decisionsOf("ACCEPTED"), ["SEND_BACK"]);
  assert.deepEqual(availableIntakeActions(row("NEXT"), false), []);
});

test("bảng chuyển: không decision nào giữ nguyên trạng thái (op lạc quan idempotent); xung đột khi sai `from`", () => {
  for (const decision of INTAKE_DECISIONS) {
    const { from, to } = INTAKE_TRANSITIONS[decision];
    assert.equal(from.includes(to), false, decision);
  }
  assert.equal(intakeTransitionBlocker("PLAN_NEXT", "LATER"), null);
  assert.match(intakeTransitionBlocker("PLAN_NEXT", "NEXT") ?? "", /người khác cập nhật/);
  assert.match(intakeTransitionBlocker("ACCEPT", "DECLINED") ?? "", /người khác cập nhật/);
});

test("Tiếp theo / Để sau vẫn ở Discovery: chặn sprint / version / trạng thái như Cần quyết định", () => {
  for (const intake of ["NEXT", "LATER"] as const) {
    assert.match(deliveryWriteBlocker({ intake }, { sprintId: "sp1" }) ?? "", /bấm Làm ngay/);
    assert.match(deliveryWriteBlocker({ intake }, { status: "IN_PROGRESS" }) ?? "", /bấm Làm ngay/);
    assert.equal(deliveryWriteBlocker({ intake }, { status: "TODO", sprintId: null }), null);
    assert.equal(isPendingIntake(intake), true);
  }
  assert.equal(isPendingIntake("ACCEPTED"), false);
  assert.equal(isPendingIntake("DECLINED"), false);
});

test("Hoàn tác: đổi kế hoạch quay về đúng chỗ cũ; trộn nguồn → không có", () => {
  assert.equal(undoIntakeDecision("PLAN_NEXT", ["PROPOSED"]), "UNPLAN");
  assert.equal(undoIntakeDecision("PLAN_NEXT", ["LATER", "LATER"]), "PLAN_LATER");
  assert.equal(undoIntakeDecision("PLAN_LATER", ["NEXT"]), "PLAN_NEXT");
  assert.equal(undoIntakeDecision("UNPLAN", ["LATER"]), "PLAN_LATER");
  assert.equal(undoIntakeDecision("PLAN_LATER", ["PROPOSED", "NEXT"]), null);
  assert.equal(undoIntakeDecision("ACCEPT", ["NEXT"]), "SEND_BACK");
  assert.equal(undoIntakeDecision("DECLINE", ["LATER"]), "REOPEN");
  assert.equal(undoIntakeDecision("REOPEN", ["DECLINED"]), null);
});

test("schema nhận đủ mọi decision; Không làm bắt buộc lý do", () => {
  for (const decision of INTAKE_DECISIONS) {
    const note = decision === "DECLINE" ? "Trùng việc khác" : null;
    assert.equal(intakeDecisionSchema.safeParse({ decision, ids: ["a"], note }).success, true, decision);
  }
  assert.equal(intakeDecisionSchema.safeParse({ decision: "DECLINE", ids: ["a"], note: "x" }).success, false);
  assert.equal(intakeDecisionSchema.safeParse({ decision: "NEXT", ids: ["a"] }).success, false);
});

test("giai đoạn Roadmap: Tiếp theo = chưa quyết định, Để sau = để sau; nhãn đủ 5 trạng thái", () => {
  assert.equal(isUndecided({ intake: "NEXT" }), true);
  assert.equal(isDeferred({ intake: "LATER" }), true);
  assert.equal(stageOf({ intake: "LATER" }), "deferred");
  assert.equal(stageOf({ intake: "ACCEPTED" }), "committed");
  assert.deepEqual(WORK_ITEM_INTAKES, ["PROPOSED", "NEXT", "LATER", "ACCEPTED", "DECLINED"]);
});

test("?state= nhận next / later; giá trị lạ → Cần quyết định", () => {
  assert.equal(parseDiscoverySection("next"), "next");
  assert.equal(parseDiscoverySection("later"), "later");
  assert.equal(parseDiscoverySection("accepted"), "acceptedRecent");
  assert.equal(parseDiscoverySection("bogus"), "proposed");
});
