import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canBotMovePlan,
  isPlanStatus,
  planChipOf,
  planNeedsAgent,
  PLAN_STATUSES,
  toPlanStatus,
  type PlanStatus,
} from "./plan";

const ALL: readonly (PlanStatus | null)[] = [null, ...PLAN_STATUSES];

test("canBotMovePlan: bot PIC đi null / can-sua → dang-len-plan → cho-duyet", () => {
  assert.equal(canBotMovePlan(null, "dang-len-plan"), true);
  assert.equal(canBotMovePlan("can-sua", "dang-len-plan"), true);
  assert.equal(canBotMovePlan("dang-len-plan", "cho-duyet"), true);
});

test("canBotMovePlan: không nhảy cóc, không tự quay về", () => {
  assert.equal(canBotMovePlan(null, "cho-duyet"), false);
  assert.equal(canBotMovePlan("can-sua", "cho-duyet"), false);
  assert.equal(canBotMovePlan("dang-len-plan", "dang-len-plan"), false);
  assert.equal(canBotMovePlan("dang-len-plan", "can-sua"), false);
});

test("canBotMovePlan: bot không bao giờ lên da-duyet (kể cả từ cho-duyet)", () => {
  for (const from of ALL) assert.equal(canBotMovePlan(from, "da-duyet"), false, `từ ${from}`);
});

test("canBotMovePlan: đang chờ duyệt / đã duyệt → bot không đổi được gì", () => {
  for (const to of PLAN_STATUSES) {
    assert.equal(canBotMovePlan("cho-duyet", to), false, `cho-duyet → ${to}`);
    assert.equal(canBotMovePlan("da-duyet", to), false, `da-duyet → ${to}`);
  }
});

test("planNeedsAgent: chưa có plan hoặc vừa bị yêu cầu sửa", () => {
  for (const s of ALL) assert.equal(planNeedsAgent(s), s === null || s === "can-sua", `${s}`);
});

test("isPlanStatus / toPlanStatus: giá trị lạ coi như chưa có plan", () => {
  assert.equal(isPlanStatus("cho-duyet"), true);
  assert.equal(isPlanStatus("CHO-DUYET"), false);
  assert.equal(isPlanStatus(null), false);
  assert.equal(isPlanStatus(3), false);
  assert.equal(toPlanStatus("da-duyet"), "da-duyet");
  assert.equal(toPlanStatus("xyz"), null);
  assert.equal(toPlanStatus(null), null);
  assert.equal(toPlanStatus(undefined), null);
});

test("planChipOf: chỉ báo 'PO đang đề xuất' khi bot thật sự đang làm / vừa được nhờ; còn lại đếm việc chờ duyệt · cần sửa", () => {
  const none = { pending: 0, needsChanges: 0 };
  assert.deepEqual(planChipOf("dang-len-plan", { pending: 5, needsChanges: 1 }), { tone: "working", text: "Agent PO đang đề xuất" });
  assert.deepEqual(planChipOf("can-sua", none), { tone: "asked", text: "Đã nhờ PO đề xuất thêm" });
  assert.deepEqual(planChipOf("cho-duyet", { pending: 3, needsChanges: 0 }), { tone: "review", text: "3 việc chờ duyệt" });
  assert.deepEqual(planChipOf("cho-duyet", { pending: 3, needsChanges: 2 }), { tone: "review", text: "3 việc chờ duyệt · 2 cần sửa" });
  assert.deepEqual(planChipOf("da-duyet", { pending: 0, needsChanges: 2 }), { tone: "review", text: "2 việc cần sửa" });
});

test("planChipOf: không còn trạng thái 'plan đã duyệt' / 'đã gửi đề xuất' treo mãi — hết việc chờ thì không có viên nào", () => {
  const none = { pending: 0, needsChanges: 0 };
  assert.equal(planChipOf("cho-duyet", none), null);
  assert.equal(planChipOf("da-duyet", none), null);
  assert.equal(planChipOf(null, { pending: 2, needsChanges: 0 }), null);
  for (const status of ALL) {
    const chip = planChipOf(status, { pending: 1, needsChanges: 1 });
    assert.doesNotMatch(chip?.text ?? "", /[Pp]lan đã duyệt|đã gửi đề xuất/);
  }
});
