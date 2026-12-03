import { test } from "node:test";
import assert from "node:assert/strict";
import {
  botCreatedPlanState,
  botPlanStateAfterEdit,
  directWorkHoldReason,
  directWorkNotHeldWhere,
  isHeldByPlan,
  leaveProjectEffect,
  notHeldByPlanWhere,
  planStateOnParentChange,
  isPlanItemHeld,
  partitionApprovals,
  planItemOrigin,
  planNeedsAgentWork,
  reviewTransition,
  toPlanItemState,
  type BulkApproveItem,
  type PlanItemState,
} from "./plan-item";

const STATES: readonly (PlanItemState | null)[] = [null, "de-xuat", "can-sua", "da-duyet", "da-bo"];

test("toPlanItemState: giá trị lạ / null → null (việc người tạo)", () => {
  assert.equal(toPlanItemState("de-xuat"), "de-xuat");
  assert.equal(toPlanItemState("da-bo"), "da-bo");
  assert.equal(toPlanItemState("cho-duyet"), null);
  assert.equal(toPlanItemState(null), null);
  assert.equal(toPlanItemState(undefined), null);
});

test("planItemOrigin: có planState = PO đề xuất; null = người tạo", () => {
  assert.equal(planItemOrigin(null), "nguoi");
  for (const s of ["de-xuat", "can-sua", "da-duyet", "da-bo"] as const) assert.equal(planItemOrigin(s), "po");
});

test("isPlanItemHeld: chỉ de-xuat / can-sua / da-bo giữ; null / da-duyet chạy", () => {
  assert.deepEqual(
    STATES.map((s) => isPlanItemHeld(s)),
    [false, true, true, false, true],
  );
});

test("isHeldByPlan: giữ khi CHÍNH việc chờ / cần sửa / đã bỏ, hoặc việc PO đề xuất trong Epic như vậy; việc người tạo không bao giờ", () => {
  for (const own of STATES) {
    for (const parent of STATES) {
      const expected = isPlanItemHeld(own) || (own !== null && isPlanItemHeld(parent));
      assert.equal(isHeldByPlan({ planState: own, parentPlanState: parent }), expected, `${own} / ${parent}`);
    }
  }
  // Việc người tạo trong Epic người tạo / đã duyệt → chạy.
  assert.equal(isHeldByPlan({ planState: null, parentPlanState: "da-duyet" }), false);
  // Việc người tạo trong Epic PO còn chờ duyệt / đã bỏ → vẫn chạy (owner 2026-11-17).
  assert.equal(isHeldByPlan({ planState: null, parentPlanState: "de-xuat" }), false);
  assert.equal(isHeldByPlan({ planState: null, parentPlanState: "da-bo" }), false);
  // Việc PO đã duyệt trong Epic PO chờ duyệt → giữ.
  assert.equal(isHeldByPlan({ planState: "da-duyet", parentPlanState: "de-xuat" }), true);
});

// ---------- Người duyệt ----------

const story = (state: PlanItemState | null, over: Partial<Parameters<typeof reviewTransition>[1]> = {}) => ({
  state,
  started: false,
  isEpic: false,
  parentState: null,
  ...over,
});

test("reviewTransition Duyệt: de-xuat / can-sua → da-duyet; trạng thái khác báo lỗi", () => {
  assert.deepEqual(reviewTransition("approve", story("de-xuat")), { to: "da-duyet" });
  assert.deepEqual(reviewTransition("approve", story("can-sua")), { to: "da-duyet" });
  for (const s of ["da-duyet", "da-bo"] as const) assert.ok("error" in reviewTransition("approve", story(s)), s);
});

test("reviewTransition: việc người tạo (null) không duyệt / góp ý / bỏ / khôi phục", () => {
  for (const a of ["approve", "changes", "drop", "restore"] as const) {
    const r = reviewTransition(a, story(null));
    assert.ok("error" in r, a);
    assert.match("error" in r ? r.error : "", /người tạo/);
  }
});

test("reviewTransition Duyệt US: Epic cha còn chờ duyệt / cần sửa / đã bỏ → duyệt Epic trước", () => {
  for (const p of ["de-xuat", "can-sua", "da-bo"] as const) {
    const r = reviewTransition("approve", story("de-xuat", { parentState: p }));
    assert.match("error" in r ? r.error : "", /Epic/, p);
  }
  assert.deepEqual(reviewTransition("approve", story("de-xuat", { parentState: "da-duyet" })), { to: "da-duyet" });
  assert.deepEqual(reviewTransition("approve", story("de-xuat", { parentState: null })), { to: "da-duyet" });
});

test("reviewTransition Duyệt Epic: không xét Epic cha", () => {
  assert.deepEqual(reviewTransition("approve", story("de-xuat", { isEpic: true, parentState: "de-xuat" })), { to: "da-duyet" });
});

test("reviewTransition Góp ý: de-xuat / đã duyệt chưa vào làm → can-sua; đã vào làm / can-sua / da-bo thì không", () => {
  assert.deepEqual(reviewTransition("changes", story("de-xuat")), { to: "can-sua" });
  assert.deepEqual(reviewTransition("changes", story("da-duyet")), { to: "can-sua" });
  assert.ok("error" in reviewTransition("changes", story("da-duyet", { started: true })));
  assert.ok("error" in reviewTransition("changes", story("can-sua")));
  assert.ok("error" in reviewTransition("changes", story("da-bo")));
});

test("reviewTransition Bỏ: de-xuat / can-sua / đã duyệt chưa vào làm → da-bo; đã vào làm thì không", () => {
  for (const s of ["de-xuat", "can-sua", "da-duyet"] as const) assert.deepEqual(reviewTransition("drop", story(s)), { to: "da-bo" }, s);
  assert.ok("error" in reviewTransition("drop", story("da-duyet", { started: true })));
  assert.ok("error" in reviewTransition("drop", story("da-bo")));
});

test("reviewTransition Khôi phục: chỉ da-bo → de-xuat", () => {
  assert.deepEqual(reviewTransition("restore", story("da-bo")), { to: "de-xuat" });
  for (const s of ["de-xuat", "can-sua", "da-duyet"] as const) assert.ok("error" in reviewTransition("restore", story(s)), s);
});

const item = (id: string, over: Partial<BulkApproveItem> = {}): BulkApproveItem => ({
  id,
  label: id,
  state: "de-xuat",
  started: false,
  isEpic: false,
  parentId: null,
  parentState: null,
  ...over,
});

test("partitionApprovals: từng việc áp luật riêng, việc không hợp lệ bỏ qua + lý do", () => {
  const r = partitionApprovals([item("a"), item("b", { state: "da-duyet" }), item("c", { state: null }), item("d", { state: "can-sua" })]);
  assert.deepEqual(r.approve, ["a", "d"]);
  assert.deepEqual(
    r.skipped.map((s) => s.id),
    ["b", "c"],
  );
  assert.ok(r.skipped.every((s) => s.reason.length > 0));
});

test("partitionApprovals: Epic duyệt trước trong cùng lượt → US con của nó duyệt được; Epic không chọn thì US bị bỏ qua", () => {
  const r = partitionApprovals([
    item("us1", { parentId: "e1", parentState: "de-xuat" }),
    item("e1", { isEpic: true }),
    item("us2", { parentId: "e2", parentState: "de-xuat" }),
  ]);
  assert.deepEqual(r.approve, ["e1", "us1"]);
  assert.deepEqual(
    r.skipped.map((s) => s.id),
    ["us2"],
  );
  assert.match(r.skipped[0].reason, /Epic/);
});

test("partitionApprovals: Epic chọn mà không duyệt được (đã bỏ) → US con vẫn bị giữ", () => {
  const r = partitionApprovals([item("e1", { isEpic: true, state: "da-bo" }), item("us1", { parentId: "e1", parentState: "da-bo" })]);
  assert.deepEqual(r.approve, []);
  assert.equal(r.skipped.length, 2);
});

test("partitionApprovals: id trùng chỉ tính 1 lần", () => {
  assert.deepEqual(partitionApprovals([item("a"), item("a")]).approve, ["a"]);
});

// ---------- Bot ----------

test("botCreatedPlanState: bot tạo trong dự án → de-xuat; ngoài dự án → null", () => {
  assert.equal(botCreatedPlanState(true), "de-xuat");
  assert.equal(botCreatedPlanState(false), null);
});

test("botPlanStateAfterEdit: Agent lên plan của dự án sửa việc can-sua xong → tự về de-xuat; trạng thái khác giữ nguyên", () => {
  assert.deepEqual(botPlanStateAfterEdit("can-sua", undefined, true), { to: "de-xuat" });
  for (const s of [null, "de-xuat", "da-duyet", "da-bo"] as const) assert.deepEqual(botPlanStateAfterEdit(s, undefined, true), { to: s }, String(s));
});

test("botPlanStateAfterEdit: bot KHÁC (không phải Agent lên plan) sửa việc can-sua → giữ can-sua", () => {
  assert.deepEqual(botPlanStateAfterEdit("can-sua", undefined, false), { to: "can-sua" });
});

test("botPlanStateAfterEdit: bot chỉ đặt da-bo, và chỉ cho việc de-xuat / can-sua", () => {
  assert.deepEqual(botPlanStateAfterEdit("de-xuat", "da-bo", true), { to: "da-bo" });
  assert.deepEqual(botPlanStateAfterEdit("can-sua", "da-bo", true), { to: "da-bo" });
  for (const s of [null, "da-duyet", "da-bo"] as const) assert.ok("error" in botPlanStateAfterEdit(s, "da-bo", true), String(s));
  for (const v of ["da-duyet", "de-xuat", "can-sua", null, 1, "x"]) {
    const r = botPlanStateAfterEdit("de-xuat", v, true);
    assert.match("error" in r ? r.error : "", /da-bo/, String(v));
  }
});

test("planNeedsAgentWork: dự án chưa lên / cần sửa như cũ, cộng dự án có việc can-sua", () => {
  assert.equal(planNeedsAgentWork(null, 0), true);
  assert.equal(planNeedsAgentWork("can-sua", 0), true);
  assert.equal(planNeedsAgentWork("cho-duyet", 0), false);
  assert.equal(planNeedsAgentWork("cho-duyet", 1), true);
  assert.equal(planNeedsAgentWork("da-duyet", 2), true);
  assert.equal(planNeedsAgentWork("dang-len-plan", 0), false);
});

// ---------- Việc vào / rời dự án ----------

const move = (over: Partial<Parameters<typeof planStateOnParentChange>[0]> = {}) => ({
  state: null,
  isBot: true,
  fromProjectId: null,
  toProjectId: "p1",
  discoveryProjectId: null,
  ...over,
});

test("planStateOnParentChange: bot (kể cả bot ADMIN) chuyển việc người tạo VÀO Epic dự án → de-xuat (không lách duyệt)", () => {
  assert.equal(planStateOnParentChange(move()), "de-xuat");
  assert.equal(planStateOnParentChange(move({ fromProjectId: "p2" })), "de-xuat");
});

test("planStateOnParentChange: không đổi khi đã ở dự án đó, người chuyển, việc đã có plan_state, hoặc mục Discovery vào đúng dự án đã gắn (adopt)", () => {
  assert.equal(planStateOnParentChange(move({ fromProjectId: "p1" })), null);
  assert.equal(planStateOnParentChange(move({ isBot: false })), null);
  for (const s of ["de-xuat", "can-sua", "da-duyet", "da-bo"] as const) assert.equal(planStateOnParentChange(move({ state: s })), s, s);
  assert.equal(planStateOnParentChange(move({ discoveryProjectId: "p1" })), null);
  assert.equal(planStateOnParentChange(move({ discoveryProjectId: "p2" })), "de-xuat");
});

test("planStateOnParentChange: việc PO đề xuất RA khỏi mọi dự án (cha không thuộc dự án nào) → null, không còn là đề xuất của dự án", () => {
  for (const isBot of [true, false]) {
    for (const s of ["de-xuat", "can-sua", "da-duyet", "da-bo"] as const) {
      assert.equal(planStateOnParentChange(move({ state: s, fromProjectId: "p1", toProjectId: null, isBot })), null, s);
    }
  }
  // Việc người tạo rời dự án: vẫn null. Việc ngoài dự án đổi cha ngoài dự án: giữ nguyên.
  assert.equal(planStateOnParentChange(move({ state: null, fromProjectId: "p1", toProjectId: null })), null);
  assert.equal(planStateOnParentChange(move({ state: "de-xuat", fromProjectId: null, toProjectId: null })), "de-xuat");
  // Sang dự án khác: vẫn là việc PO đề xuất, chờ người duyệt dự án đó.
  assert.equal(planStateOnParentChange(move({ state: "de-xuat", fromProjectId: "p1", toProjectId: "p2" })), "de-xuat");
});

// Việc PO đề xuất chờ duyệt, giao bot, chưa ai làm, Epic cha người tạo.
const leaving = (over: Partial<Parameters<typeof leaveProjectEffect>[0]> = {}) => ({
  state: "de-xuat" as PlanItemState | null,
  parentState: null,
  isEpic: false,
  startedByAgent: false,
  status: "TODO",
  assigneeIsBot: true,
  ...over,
});

test("leaveProjectEffect: việc chờ duyệt / cần sửa / đã bỏ rời dự án → thôi là đề xuất; giao bot mà chưa làm → bỏ người làm (không tự chạy)", () => {
  for (const state of ["de-xuat", "can-sua", "da-bo"] as const) {
    assert.deepEqual(leaveProjectEffect(leaving({ state })), { release: true, clearAssignee: true }, state);
  }
});

test("leaveProjectEffect: giao người / chưa giao, đã có nhãn dây chuyền, hoặc không còn TO DO → giữ người làm", () => {
  assert.deepEqual(leaveProjectEffect(leaving({ assigneeIsBot: false })), { release: true, clearAssignee: false });
  assert.deepEqual(leaveProjectEffect(leaving({ startedByAgent: true })), { release: true, clearAssignee: false });
  assert.deepEqual(leaveProjectEffect(leaving({ status: "IN_PROGRESS" })), { release: true, clearAssignee: false });
  assert.deepEqual(leaveProjectEffect(leaving({ status: "DONE" })), { release: true, clearAssignee: false });
});

test("leaveProjectEffect: việc đã duyệt → chỉ thôi là đề xuất, không đổi gì khác; việc người tạo → không đụng", () => {
  assert.deepEqual(leaveProjectEffect(leaving({ state: "da-duyet" })), { release: true, clearAssignee: false });
  assert.deepEqual(leaveProjectEffect(leaving({ state: null })), { release: false, clearAssignee: false });
  assert.deepEqual(leaveProjectEffect(leaving({ state: null, parentState: "de-xuat" })), { release: false, clearAssignee: false });
});

test("leaveProjectEffect: việc đã duyệt nhưng Epic cha còn chờ duyệt / cần sửa / đã bỏ (đang bị giữ) → cũng bỏ người làm là bot", () => {
  for (const parentState of ["de-xuat", "can-sua", "da-bo"] as const) {
    assert.deepEqual(leaveProjectEffect(leaving({ state: "da-duyet", parentState })), { release: true, clearAssignee: true }, parentState);
  }
  assert.deepEqual(leaveProjectEffect(leaving({ state: "da-duyet", parentState: "da-duyet" })), { release: true, clearAssignee: false });
});

test("leaveProjectEffect: Epic không ai nhận làm → không bỏ người làm của Epic", () => {
  assert.deepEqual(leaveProjectEffect(leaving({ isEpic: true })), { release: true, clearAssignee: false });
});

// ---------- Việc giao thẳng cho bot (PO / Review / UI-UX / Tester / Research / Marketing) ----------

test("directWorkHoldReason: việc PO đề xuất chưa duyệt / cần sửa / đã bỏ còn TO DO → giữ, kèm lý do", () => {
  assert.match(directWorkHoldReason({ planState: "de-xuat", parentPlanState: null, status: "TODO" }) ?? "", /Chờ duyệt.*chờ PIC dự án duyệt/);
  assert.match(directWorkHoldReason({ planState: "can-sua", parentPlanState: null, status: "TODO" }) ?? "", /Cần sửa/);
  assert.match(directWorkHoldReason({ planState: "da-bo", parentPlanState: null, status: "TODO" }) ?? "", /đã bị bỏ/);
  assert.match(directWorkHoldReason({ planState: "da-duyet", parentPlanState: "de-xuat", status: "TODO" }) ?? "", /Epic.*Chờ duyệt/);
  assert.match(directWorkHoldReason({ planState: "da-duyet", parentPlanState: "da-bo", status: "TODO" }) ?? "", /Epic.*đã bị bỏ/);
});

test("directWorkHoldReason: việc đang làm / đã xong không bao giờ bị giữ lại", () => {
  for (const status of ["IN_PROGRESS", "DONE"]) {
    for (const planState of ["de-xuat", "can-sua", "da-bo"] as const) {
      assert.equal(directWorkHoldReason({ planState, parentPlanState: null, status }), null, `${planState} ${status}`);
      assert.equal(directWorkHoldReason({ planState: "da-duyet", parentPlanState: planState, status }), null);
    }
  }
});

test("directWorkHoldReason: việc người tạo / việc đã duyệt trong Epic không bị giữ → làm bình thường", () => {
  assert.equal(directWorkHoldReason({ planState: null, parentPlanState: null, status: "TODO" }), null);
  assert.equal(directWorkHoldReason({ planState: null, parentPlanState: "de-xuat", status: "TODO" }), null);
  assert.equal(directWorkHoldReason({ planState: "da-duyet", parentPlanState: "da-duyet", status: "TODO" }), null);
  assert.equal(directWorkHoldReason({ planState: "da-duyet", parentPlanState: null, status: "TODO" }), null);
});

test("directWorkHoldReason: subtask giao thẳng theo việc cha — chỉ giữ khi cả việc cha lẫn subtask còn TO DO", () => {
  const parent = { planState: "de-xuat" as const, parentPlanState: null };
  assert.notEqual(directWorkHoldReason({ ...parent, status: "TODO", subtaskStatus: "TODO" }), null);
  assert.equal(directWorkHoldReason({ ...parent, status: "TODO", subtaskStatus: "IN_PROGRESS" }), null);
  assert.equal(directWorkHoldReason({ ...parent, status: "IN_PROGRESS", subtaskStatus: "TODO" }), null);
});

test("notHeldByPlanWhere / directWorkNotHeldWhere: việc người tạo hoặc đã duyệt (Epic cha không giữ); việc giao thẳng thêm 'đã rời TO DO'", () => {
  const free = { OR: [{ planState: null }, { planState: "da-duyet" }] };
  assert.deepEqual(notHeldByPlanWhere(), {
    OR: [{ planState: null }, { AND: [{ planState: "da-duyet" }, { OR: [{ parentId: null }, { parent: { is: free } }] }] }],
  });
  assert.deepEqual(directWorkNotHeldWhere(), { OR: [{ status: { not: "TODO" } }, notHeldByPlanWhere()] });
});
