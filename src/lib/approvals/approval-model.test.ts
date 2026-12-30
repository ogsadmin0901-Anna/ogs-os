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
  approvalsEntryVisible,
  budgetWaitsFor,
  canRequestChangesAt,
  codeMergeOutcome,
  codeReviewAiKeyOf,
  codeReviewItemId,
  codeReviewItemsFor,
  codeReviewTargetOf,
  groupApprovalItems,
  isFinOrPeopleTask,
  parseApprovalItemId,
  parseChangeReason,
  quoteWaitsFor,
  reviewKindOf,
  taskWaitsFor,
  withoutItem,
  type ApprovalItem,
  type ApprovalKind,
  type ApprovalViewer,
  type CodeReviewSource,
  type TaskWaitFacts,
} from "./approval-model";
import { codeReviewResponsible, type CodeReviewFacts, type WaitingPerson } from "@/lib/waiting/waiting-model";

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
  const draft = { finalFileUrl: "https://drive.example/pl", ceoApprovedAt: null };
  assert.equal(annexWaitsFor(CEO, { status: "DRAFTING", ...draft }), true);
  assert.equal(annexWaitsFor(CEO, { status: "SUBMITTED", ...draft }), true, "trạng thái cũ Chờ CEO duyệt = Đang soạn");
  assert.equal(annexWaitsFor(CEO, { status: "DRAFTING", finalFileUrl: null, ceoApprovedAt: null }), false, "chưa có link bản nháp");
  assert.equal(annexWaitsFor(CEO, { status: "DRAFTING", ...draft, ceoApprovedAt: "2026-12-20T00:00:00Z" }), false, "CEO đã duyệt");
  assert.equal(annexWaitsFor(CEO, { status: "NOT_STARTED", ...draft }), false);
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
  assert.equal(annexWaitsFor(MGR_A, { status: "DRAFTING", finalFileUrl: "https://drive.example/pl", ceoApprovedAt: null }), false);
  assert.equal(budgetWaitsFor(MGR_A, { status: "DRAFT", customer: IN_A }), true, "chờ Duyệt để trình");
  assert.equal(budgetWaitsFor(MGR_A, { status: "DRAFT", customer: IN_B }), false);
  assert.equal(budgetWaitsFor(MGR_A, { status: "SUBMITTED", customer: IN_A }), false, "đã trình — chờ CEO");
});

test("OGS-329: Manager kiêm Finance — gộp quyền: báo giá vào hàng chờ như Manager (đúng team); kế hoạch / ngân sách vẫn duyệt để trình được", () => {
  const mgrFin = viewer({ roleKeys: ["v63_mgr", "v63_fin"], managedTeamIds: ["team-a"] })!;
  assert.equal(quoteWaitsFor(mgrFin, { status: "PENDING_MANAGER", customer: IN_A }), true);
  assert.equal(quoteWaitsFor(mgrFin, { status: "PENDING_MANAGER", customer: IN_B }), false, "khách team B");
  assert.equal(budgetWaitsFor(mgrFin, { status: "DRAFT", customer: IN_A }), true);
  // Tài chính & Nhân sự + Quản lý kinh doanh (tài khoản của AC2) — như trên.
  const finpplMgr = viewer({ roleKeys: ["v63_finppl", "v63_mgr"], managedTeamIds: ["team-a"] })!;
  assert.equal(quoteWaitsFor(finpplMgr, { status: "PENDING_MANAGER", customer: IN_A }), true);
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
  reviewKind: reviewKindOf(kind),
  prUrl: null,
  prLinks: [],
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
  for (const kind of APPROVAL_KINDS) assert.equal(canRequestChangesAt(CEO, kind), kind !== "annex", kind);
  assert.equal(canRequestChangesAt(CEO, "annex"), false, "OGS-368: phụ lục không còn trả về Nháp — CEO chỉ Duyệt");
  assert.equal(canRequestChangesAt(MGR_A, "code"), true, "OGS-318: thẻ Duyệt mã có Trả sửa (góp ý cho Agent Dev, lý do bắt buộc)");
});

// ---------- OGS-323: Duyệt code ----------

const person = (id: string, over: Partial<WaitingPerson> = {}): WaitingPerson => ({ id, isAgent: false, isAdmin: false, ...over });
const AGENT_DEV = person("bot-dev", { isAgent: true });
const AN_THIEN = "u-an-thien";

/** Việc do Agent Dev làm, an.thien là người phụ trách — người chịu trách nhiệm duyệt theo luật cũ (codeReviewResponsible). */
const devTaskFacts = (over: Partial<CodeReviewFacts> = {}): CodeReviewFacts => ({
  managers: [person(AN_THIEN)],
  projectOwner: person("u-pic"),
  reporter: person("u-reporter"),
  assignee: AGENT_DEV,
  actorId: null,
  ...over,
});

const source = (key: string, facts: CodeReviewFacts, over: Partial<CodeReviewSource> = {}): CodeReviewSource => ({
  key,
  code: `OGS-${key.slice(2)}`,
  title: `Việc ${key}`,
  spaceName: "Ogs OS",
  href: `/spaces/s1/work-items/${key.slice(2)}`,
  since: new Date("2026-12-27T03:00:00Z"),
  responsibleId: codeReviewResponsible(facts),
  prs: [{ repo: "org/ogs-os", url: `https://github.com/org/ogs-os/pull/${key.slice(2)}` }],
  ...over,
});

test("Duyệt code: id dạng code:w-<id> / code:s-<id>, tách lại được; khoá sai → null", () => {
  assert.equal(codeReviewItemId("w:abc123"), "code:w-abc123");
  assert.equal(codeReviewItemId("s:xyz_9"), "code:s-xyz_9");
  assert.deepEqual(parseApprovalItemId(codeReviewItemId("w:abc123")), { kind: "code", sourceId: "w-abc123" });
  for (const bad of ["", "w:", "x:abc", "w:a b", "abc"]) assert.equal(codeReviewItemId(bad), null, bad);
  assert.equal(reviewKindOf("code"), "code_review");
  for (const kind of APPROVAL_KINDS.filter((k) => k !== "code")) assert.equal(reviewKindOf(kind), "result_review", kind);
});

test("AC1: việc do Agent AI làm, an.thien chịu trách nhiệm duyệt → 2 dòng Duyệt code có link PR + Mở việc; số = số dòng", () => {
  const sources = [source("w:0361", devTaskFacts()), source("w:0363", devTaskFacts())];
  const items = codeReviewItemsFor(AN_THIEN, sources);
  assert.equal(items.length, 2);
  for (const it of items) {
    assert.equal(it.kind, "code");
    assert.equal(it.reviewKind, "code_review");
    assert.match(it.prUrl ?? "", /^https:\/\/github\.com\/org\/ogs-os\/pull\/\d+$/);
    assert.ok(it.href, "có link Mở việc");
    assert.equal(it.canRequestChanges, true, "OGS-318: Trả sửa ngay trên thẻ");
    assert.equal(it.level, null);
  }
  // Cộng thêm dòng Duyệt kết quả: số = tổng số dòng.
  const list = approvalList([...items, item("task", "t1", null)]);
  assert.equal(list.count, 3);
  assert.equal(list.count, list.items.length);
  assert.deepEqual(groupApprovalItems(list.items).map((g) => g.kind), ["task", "code"]);
});

test("AC2: người không chịu trách nhiệm duyệt (kể cả admin, PIC dự án, người tạo) không thấy dòng Duyệt code", () => {
  const sources = [source("w:0361", devTaskFacts()), source("w:0363", devTaskFacts())];
  for (const other of ["u-pic", "u-reporter", "u-admin", "bot-dev"]) assert.deepEqual(codeReviewItemsFor(other, sources), [], other);
  // Quy trình chỉ định Người duyệt code → chỉ người đó, an.thien (người phụ trách) không thấy nữa.
  const designated = [source("w:0361", { ...devTaskFacts(), designatedId: "u-reviewer" })];
  assert.equal(codeReviewItemsFor("u-reviewer", designated).length, 1);
  assert.deepEqual(codeReviewItemsFor(AN_THIEN, designated), []);
  // Không có ai chịu trách nhiệm → không hiện cho ai.
  assert.deepEqual(codeReviewItemsFor(AN_THIEN, [source("w:9", devTaskFacts(), { responsibleId: null })]), []);
});

test("Chuỗi dự phòng khi chưa gán: người phụ trách → PIC dự án → người tạo (không thêm luật CEO riêng)", () => {
  assert.equal(codeReviewItemsFor("u-pic", [source("w:1", devTaskFacts({ managers: [null] }))]).length, 1);
  assert.equal(codeReviewItemsFor("u-reporter", [source("w:2", devTaskFacts({ managers: [null], projectOwner: null }))]).length, 1);
});

test("Ngoại lệ: chưa có link PR → vẫn hiện, prUrl null; việc vừa Duyệt kết quả vừa Duyệt code → 2 dòng khác loại", () => {
  const [noPr] = codeReviewItemsFor(AN_THIEN, [source("w:0361", devTaskFacts(), { prs: [] })]);
  assert.equal(noPr.prUrl, null);
  assert.deepEqual(noPr.prLinks, []);
  const both = approvalList([item("task", "0361", null), ...codeReviewItemsFor(AN_THIEN, [source("w:0361", devTaskFacts())])]);
  assert.equal(both.count, 2);
  assert.deepEqual(both.items.map((i) => i.reviewKind).sort(), ["code_review", "result_review"]);
  // Việc nhiều repo: mọi PR, prUrl = PR đầu.
  const prs = [
    { repo: "org/a", url: "https://github.com/org/a/pull/1" },
    { repo: "org/b", url: "https://github.com/org/b/pull/2" },
  ];
  const [multi] = codeReviewItemsFor(AN_THIEN, [source("s:sub1", devTaskFacts(), { prs })]);
  assert.equal(multi.id, "code:s-sub1");
  assert.equal(multi.prUrl, prs[0].url);
  assert.deepEqual(multi.prLinks, prs);
});

test("AC4: Duyệt code xong (hết nhãn chờ) → tải lại không còn dòng, số giảm 1", () => {
  const before = approvalList(codeReviewItemsFor(AN_THIEN, [source("w:0361", devTaskFacts()), source("w:0363", devTaskFacts())]));
  const after = approvalList(codeReviewItemsFor(AN_THIEN, [source("w:0363", devTaskFacts())]));
  assert.equal(after.count, before.count - 1);
  assert.deepEqual(after.items.map((i) => i.id), ["code:w-0363"]);
});

test("AC3: nút / chip hiện cho CEO / Quản trị / Manager (cả khi 0) và cho người có ít nhất 1 dòng", () => {
  assert.equal(approvalsEntryVisible({ canApprove: true, count: 0, active: false }), true);
  assert.equal(approvalsEntryVisible({ canApprove: true, count: null, active: false }), true);
  assert.equal(approvalsEntryVisible({ canApprove: false, count: 1, active: false }), true, "nhân viên có 1 PR chờ duyệt");
  assert.equal(approvalsEntryVisible({ canApprove: false, count: 0, active: false }), false);
  assert.equal(approvalsEntryVisible({ canApprove: false, count: null, active: false }), false, "chưa tải xong");
  assert.equal(approvalsEntryVisible({ canApprove: false, count: 0, active: true }), true, "đang mở — duyệt xong dòng cuối không biến mất ngay");
});

// ---------- OGS-318: Duyệt mã ngay trên thẻ Hộp xử lý ----------

test("OGS-318: id gốc dòng Duyệt mã → việc / việc con cho approveCode; sai dạng → null", () => {
  assert.deepEqual(codeReviewTargetOf("w-abc123"), { workItemId: "abc123" });
  assert.deepEqual(codeReviewTargetOf("s-xyz_9"), { subtaskId: "xyz_9" });
  for (const bad of ["", "w-", "x-abc", "abc", "w_abc", "w-a b"]) assert.equal(codeReviewTargetOf(bad), null, bad);
  // Đi vòng: khoá tab AI → id dòng → id gốc → việc.
  const parsed = parseApprovalItemId(codeReviewItemId("w:0361"));
  assert.ok(parsed);
  assert.deepEqual(codeReviewTargetOf(parsed.sourceId), { workItemId: "0361" });
});

test("OGS-318: dòng Duyệt mã ↔ khoá nhóm chờ duyệt mã của tab AI (để Hộp xử lý không đếm 2 lần)", () => {
  assert.equal(codeReviewAiKeyOf("code:w-0361"), "codeReview:w:0361");
  assert.equal(codeReviewAiKeyOf("code:s-sub1"), "codeReview:s:sub1");
  assert.equal(codeReviewAiKeyOf("task:0361"), null, "dòng Duyệt kết quả không trùng tab AI");
  assert.equal(codeReviewAiKeyOf("rác"), null);
});

test("OGS-318: kết quả gộp sau Duyệt mã — xung đột / đang gộp / đã gộp / sang bước khác", () => {
  assert.equal(codeMergeOutcome({ state: "ai:dang-code", mergeConflict: { details: ["src/a.ts"] } }), "conflict");
  assert.equal(codeMergeOutcome({ state: "ai:dang-gop", mergeConflict: null }), "merging");
  assert.equal(codeMergeOutcome({ state: "ai:cho-duyet-code", mergeConflict: null }), "merging");
  assert.equal(codeMergeOutcome({ state: "ai:xong", mergeConflict: null }), "merged");
  assert.equal(codeMergeOutcome(null), "moved");
});
