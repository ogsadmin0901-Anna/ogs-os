import { test } from "node:test";
import assert from "node:assert/strict";
import { workViewScopeOf, type ViewerFacts } from "@/lib/tasks/work-view-model";
import { TASK_REVIEW_MSG } from "@/lib/task-review-model";
import {
  APPROVAL_KINDS,
  annexWaitsFor,
  approvalItemId,
  approvalList,
  approvalViewerOf,
  budgetWaitsFor,
  canRequestChangesAt,
  groupApprovalItems,
  isFinOrPeopleTask,
  parseApprovalItemId,
  parseChangeReason,
  quoteWaitsFor,
  taskWaitsFor,
  withoutItem,
  type ApprovalItem,
  type ApprovalKind,
  type ApprovalViewer,
  type TaskWaitFacts,
} from "./approval-model";

// OGS-179 — luật gộp "Chờ tôi duyệt": ai thấy nút, mỗi vai thấy mục nào, đúng cấp đang chờ, số đếm = số dòng, Trả sửa bắt buộc lý do.

const facts = (over: Partial<ViewerFacts>): ViewerFacts => ({
  userId: "u-me",
  isAdmin: false,
  isBot: false,
  roleKeys: [],
  teamId: null,
  managedTeamIds: [],
  ...over,
});

const viewer = (over: Partial<ViewerFacts>): ApprovalViewer | null => {
  const f = facts(over);
  return approvalViewerOf(f.userId, workViewScopeOf(f), f.isBot);
};

const CEO = viewer({ roleKeys: ["v63_ceo"] })!;
const ADMIN = viewer({ isAdmin: true })!;
/** Manager team A. */
const MGR_A = viewer({ roleKeys: ["v63_mgr"], managedTeamIds: ["team-a"] })!;

const IN_A = { ownerId: "u-other", teamId: "team-a" };
const IN_B = { ownerId: "u-other", teamId: "team-b" };

test("AC1: Staff / Finance / People / bot không có hàng chờ (không thấy nút, API 403)", () => {
  assert.equal(viewer({ roleKeys: [] }), null, "Staff");
  assert.equal(viewer({ roleKeys: ["v63_staff"] }), null, "Staff V6.3");
  assert.equal(viewer({ roleKeys: ["v63_fin"] }), null, "Finance");
  assert.equal(viewer({ roleKeys: ["accountant"] }), null, "kế toán");
  assert.equal(viewer({ roleKeys: ["v63_ppl"] }), null, "People");
  assert.equal(viewer({ roleKeys: ["v63_ceo"], isBot: true }), null, "bot");
  // OGS-226 (bỏ vai cũ): vai CEO cũ không kèm CEO V6.3 không còn hàng chờ cấp CEO.
  assert.equal(viewer({ roleKeys: ["ceo"] }), null, "CEO cũ");
  assert.equal(CEO.kind, "ceo");
  assert.equal(ADMIN.kind, "ceo", "Quản trị như CEO (Q3)");
  assert.equal(MGR_A.kind, "manager");
  assert.equal(viewer({ roleKeys: ["v63_mgr", "v63_fin"] })?.kind, "manager", "Manager kiêm Finance vẫn có nút");
});

test("id dạng <loại>:<id gốc> — tách lại được, sai dạng → null", () => {
  for (const kind of APPROVAL_KINDS) {
    assert.deepEqual(parseApprovalItemId(approvalItemId(kind, "abc123")), { kind, sourceId: "abc123" });
  }
  assert.deepEqual(parseApprovalItemId("quote%3Aabc"), { kind: "quote", sourceId: "abc" });
  for (const bad of ["", "abc", ":abc", "quote:", "spend:abc", "quote:a b", `task:${"x".repeat(41)}`, 12, null]) {
    assert.equal(parseApprovalItemId(bad), null, String(bad));
  }
});

test("AC2: CEO thấy báo giá / phụ lục / kế hoạch / ngân sách đang chờ CEO — không thấy bước của Manager", () => {
  assert.equal(quoteWaitsFor(CEO, { status: "PENDING_CEO", customer: IN_B }), true);
  assert.equal(quoteWaitsFor(CEO, { status: "PENDING_MANAGER", customer: IN_B }), false);
  assert.equal(annexWaitsFor(CEO, { status: "SUBMITTED" }), true);
  assert.equal(annexWaitsFor(CEO, { status: "DRAFT" }), false);
  assert.equal(budgetWaitsFor(CEO, { status: "SUBMITTED", customer: IN_B }), true);
  assert.equal(budgetWaitsFor(CEO, { status: "DRAFT", customer: IN_B }), false);
  assert.equal(budgetWaitsFor(CEO, { status: "APPROVED", customer: IN_B }), false);
  assert.equal(quoteWaitsFor(ADMIN, { status: "PENDING_CEO", customer: IN_B }), true, "Quản trị như CEO");
});

test("AC3: Manager team A chỉ thấy mục của team A, không thấy phụ lục, không thấy bước CEO", () => {
  assert.equal(quoteWaitsFor(MGR_A, { status: "PENDING_MANAGER", customer: IN_A }), true);
  assert.equal(quoteWaitsFor(MGR_A, { status: "PENDING_MANAGER", customer: IN_B }), false, "khách team B");
  assert.equal(quoteWaitsFor(MGR_A, { status: "PENDING_MANAGER", customer: { ownerId: "u-me", teamId: "team-b" } }), true, "khách mình phụ trách");
  assert.equal(quoteWaitsFor(MGR_A, { status: "PENDING_MANAGER", customer: { ownerId: null, teamId: null } }), false, "khách chưa gắn team");
  assert.equal(quoteWaitsFor(MGR_A, { status: "PENDING_CEO", customer: IN_A }), false);
  assert.equal(annexWaitsFor(MGR_A, { status: "SUBMITTED" }), false);
  assert.equal(budgetWaitsFor(MGR_A, { status: "DRAFT", customer: IN_A }), true, "chờ Duyệt để trình");
  assert.equal(budgetWaitsFor(MGR_A, { status: "DRAFT", customer: IN_B }), false);
  assert.equal(budgetWaitsFor(MGR_A, { status: "SUBMITTED", customer: IN_A }), false, "đã trình — chờ CEO");
});

test("Manager kiêm Finance: báo giá chỉ xem (luật OGS-176) — không vào hàng chờ; kế hoạch / ngân sách vẫn duyệt để trình được", () => {
  const mgrFin = viewer({ roleKeys: ["v63_mgr", "v63_fin"], managedTeamIds: ["team-a"] })!;
  assert.equal(quoteWaitsFor(mgrFin, { status: "PENDING_MANAGER", customer: IN_A }), false);
  assert.equal(budgetWaitsFor(mgrFin, { status: "DRAFT", customer: IN_A }), true);
});

const task = (over: Partial<TaskWaitFacts>): TaskWaitFacts => ({
  pending: 1,
  assigneeId: "u-doer",
  reviewerId: "u-me",
  assigneeIsAgent: false,
  spaceType: "SCRUM",
  area: "INTERNAL",
  workspace: "business",
  ...over,
});

test("Việc 2 cấp: Manager thấy đúng việc mình là Người duyệt ở cấp 1; CEO không thấy khi còn chờ cấp 1", () => {
  assert.equal(taskWaitsFor(MGR_A, task({})), true);
  assert.equal(taskWaitsFor(MGR_A, task({ reviewerId: "u-other" })), false, "Người duyệt khác");
  assert.equal(taskWaitsFor(MGR_A, task({ pending: 2 })), false, "đã qua cấp 1 — chờ CEO");
  assert.equal(taskWaitsFor(MGR_A, task({ pending: null })), false, "không chờ duyệt / vòng đã chốt");
  const ceoFin = task({ reviewerId: "u-mgr", spaceType: "HR_FIN", area: "FINANCE", workspace: "finance_legal" });
  assert.equal(taskWaitsFor(CEO, ceoFin), false, "việc FIN còn chờ cấp 1 → CEO chưa thấy");
});

test("AC2: CEO thấy việc FIN / People chờ cấp CEO; việc thường chờ cấp CEO chỉ khi mình là Người duyệt đã chọn", () => {
  assert.equal(taskWaitsFor(CEO, task({ pending: 2, reviewerId: null, spaceType: "HR_FIN", area: "FINANCE", workspace: "finance_legal" })), true);
  assert.equal(taskWaitsFor(CEO, task({ pending: 2, reviewerId: null, spaceType: "HR_FIN", area: "PEOPLE", workspace: "people" })), true);
  assert.equal(taskWaitsFor(CEO, task({ pending: 2, reviewerId: "u-mgr", area: "CLIENTS", workspace: "finance_legal", spaceType: "HR_FIN" })), true);
  assert.equal(taskWaitsFor(CEO, task({ pending: 2, reviewerId: "u-mgr" })), false, "việc Nội bộ thường — không vào hàng chờ CEO");
  assert.equal(taskWaitsFor(CEO, task({ pending: 2, reviewerId: "u-me" })), true, "CEO là Người duyệt đã chọn");
  assert.equal(taskWaitsFor(CEO, task({ pending: 1, reviewerId: "u-mgr" })), false);
});

test("Việc: người làm không tự duyệt, việc của Agent không vào hàng chờ", () => {
  assert.equal(taskWaitsFor(MGR_A, task({ assigneeId: "u-me" })), false);
  assert.equal(taskWaitsFor(CEO, task({ pending: 2, assigneeId: "u-me", spaceType: "HR_FIN" })), false);
  assert.equal(taskWaitsFor(MGR_A, task({ assigneeIsAgent: true })), false);
});

test("isFinOrPeopleTask: space HR & FIN, Không gian Finance / People, workspace finance_legal / people", () => {
  assert.equal(isFinOrPeopleTask({ spaceType: "HR_FIN", area: "CLIENTS", workspace: "client" }), true);
  assert.equal(isFinOrPeopleTask({ spaceType: "SCRUM", area: "FINANCE", workspace: null }), true);
  assert.equal(isFinOrPeopleTask({ spaceType: "SCRUM", area: "PEOPLE", workspace: null }), true);
  assert.equal(isFinOrPeopleTask({ spaceType: "CRM", area: "CLIENTS", workspace: "finance_legal" }), true);
  assert.equal(isFinOrPeopleTask({ spaceType: "SCRUM", area: "INTERNAL", workspace: "business" }), false);
  assert.equal(isFinOrPeopleTask({ spaceType: null, area: null, workspace: null }), false);
});

const item = (kind: ApprovalKind, id: string, submittedAt: string | null, title = id): ApprovalItem => ({
  id: approvalItemId(kind, id),
  kind,
  title,
  code: null,
  context: null,
  level: 2,
  submittedBy: null,
  submittedAt,
  href: null,
  canRequestChanges: true,
});

test("AC2: đủ 5 nhóm theo thứ tự Báo giá · Phụ lục · Kế hoạch · Ngân sách · Việc; số đếm = số dòng", () => {
  const items = [
    item("task", "t1", "2026-12-20T01:00:00Z"),
    item("budget", "b1", "2026-12-20T01:00:00Z"),
    item("annex", "a1", "2026-12-20T01:00:00Z"),
    item("plan", "p1", "2026-12-20T01:00:00Z"),
    item("quote", "q1", "2026-12-20T01:00:00Z"),
  ];
  const list = approvalList(items);
  assert.equal(list.count, 5);
  assert.equal(list.count, list.items.length);
  assert.deepEqual(
    groupApprovalItems(items).map((g) => g.kind),
    ["quote", "annex", "plan", "budget", "task"],
  );
});

test("Trong nhóm: trình sớm trước, chưa rõ ngày cuối; bỏ dòng trùng; nhóm rỗng không hiện", () => {
  const items = [
    item("task", "late", "2026-12-21T01:00:00Z"),
    item("task", "unknown", null),
    item("task", "early", "2026-12-19T01:00:00Z"),
    item("task", "early", "2026-12-19T01:00:00Z"),
  ];
  const groups = groupApprovalItems(items);
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].items.map((i) => i.id),
    ["task:early", "task:late", "task:unknown"],
  );
  assert.equal(approvalList(items).count, 3);
  assert.deepEqual(groupApprovalItems([]), []);
});

test("AC6: Duyệt / Trả sửa xong → dòng rời danh sách, số giảm đúng 1", () => {
  const list = approvalList([item("quote", "q1", null), item("task", "t1", null), item("task", "t2", null)]);
  const after = withoutItem(list, "task:t1");
  assert.equal(after.count, list.count - 1);
  assert.deepEqual(
    after.items.map((i) => i.id),
    ["quote:q1", "task:t2"],
  );
  assert.equal(withoutItem(after, "task:khong-co").count, after.count);
});

test("AC5: Trả sửa bắt buộc lý do (bỏ khoảng trắng), tối đa 2000 ký tự", () => {
  for (const blank of ["", "   ", "\n\t ", undefined, null, 42]) {
    assert.deepEqual(parseChangeReason(blank), { error: TASK_REVIEW_MSG.needReason }, String(blank));
  }
  assert.deepEqual(parseChangeReason("  Sai giá  "), { value: "Sai giá" });
  assert.deepEqual(parseChangeReason("x".repeat(2001)), { error: TASK_REVIEW_MSG.reasonTooLong });
});

test("Trả sửa: kế hoạch / ngân sách ở bước Duyệt để trình (Manager) không có Trả sửa; bước khác có", () => {
  assert.equal(canRequestChangesAt(MGR_A, "plan"), false);
  assert.equal(canRequestChangesAt(MGR_A, "budget"), false);
  assert.equal(canRequestChangesAt(MGR_A, "quote"), true);
  assert.equal(canRequestChangesAt(MGR_A, "task"), true);
  for (const kind of APPROVAL_KINDS) assert.equal(canRequestChangesAt(CEO, kind), true, kind);
});
