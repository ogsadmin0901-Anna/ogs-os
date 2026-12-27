import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canSeePlanProposals,
  codeReviewNoticeTitle,
  needsHumanNoticeTitle,
  codeReviewResponsible,
  planProposalNoticeTitle,
  planProposalReviewer,
  waitingReminderKey,
  waitingSummaryTitle,
  waitingTotal,
  groupPlanProposals,
  waitingAgeLabel,
  type CodeReviewFacts,
  type WaitingPerson,
} from "./waiting-model";

const human = (id: string, isAdmin = false): WaitingPerson => ({ id, isAgent: false, isAdmin });
const bot = (id: string): WaitingPerson => ({ id, isAgent: true, isAdmin: false });
const base: CodeReviewFacts = { managers: [], projectOwner: null, reporter: human("u-rep"), assignee: bot("b-dev"), actorId: "b-dev" };

test("duyệt code: người phụ trách được chọn trước PIC dự án / người tạo", () => {
  assert.equal(codeReviewResponsible({ ...base, managers: [human("u-mgr")], projectOwner: human("u-pic") }), "u-mgr");
});

test("duyệt code: subtask — người phụ trách của subtask trước, bot thì tới người phụ trách việc cha", () => {
  assert.equal(codeReviewResponsible({ ...base, managers: [human("u-sub"), human("u-item")] }), "u-sub");
  assert.equal(codeReviewResponsible({ ...base, managers: [bot("b-x"), human("u-item")] }), "u-item");
  assert.equal(codeReviewResponsible({ ...base, managers: [null, human("u-item")] }), "u-item");
});

test("duyệt code: việc trong dự án có PIC → PIC (người tạo không duyệt được khi dự án có PIC)", () => {
  assert.equal(codeReviewResponsible({ ...base, projectOwner: human("u-pic") }), "u-pic");
});

test("duyệt code: dự án có PIC là bot → người tạo KHÔNG được duyệt; chỉ người tạo là admin mới được", () => {
  assert.equal(codeReviewResponsible({ ...base, projectOwner: bot("b-pic") }), null);
  assert.equal(codeReviewResponsible({ ...base, projectOwner: bot("b-pic"), reporter: human("u-rep", true) }), "u-rep");
});

test("duyệt code: việc lẻ → người tạo; người tạo là bot → không ai (người được giao không có quyền duyệt), trừ khi là admin", () => {
  assert.equal(codeReviewResponsible(base), "u-rep");
  assert.equal(codeReviewResponsible({ ...base, reporter: bot("b-po"), assignee: human("u-an") }), null);
  assert.equal(codeReviewResponsible({ ...base, reporter: bot("b-po"), assignee: human("u-an", true) }), "u-an");
});

test("duyệt code: không chọn chính người vừa đổi", () => {
  assert.equal(codeReviewResponsible({ ...base, managers: [human("u-mgr")], projectOwner: human("u-pic"), actorId: "u-mgr" }), "u-pic");
});

test("việc PO đề xuất: người duyệt = PIC dự án (người thật, không phải người vừa đổi)", () => {
  assert.equal(planProposalReviewer({ id: "u-pic", isAgent: false }, "b-po"), "u-pic");
  assert.equal(planProposalReviewer({ id: "b-pic", isAgent: true }, "b-po"), null);
  assert.equal(planProposalReviewer(null, "b-po"), null);
  assert.equal(planProposalReviewer({ id: "u-pic", isAgent: false }, "u-pic"), null);
});

test("việc PO đề xuất: PIC và admin thấy trong danh sách, người khác không", () => {
  assert.equal(canSeePlanProposals({ id: "u-pic", isAdmin: false }, "u-pic"), true);
  assert.equal(canSeePlanProposals({ id: "u-admin", isAdmin: true }, "u-pic"), true);
  assert.equal(canSeePlanProposals({ id: "u-an", isAdmin: false }, "u-pic"), false);
  assert.equal(canSeePlanProposals({ id: "u-an", isAdmin: false }, null), false);
});

test("câu thông báo", () => {
  // OGS-331 AC1 / AC4: tiêu đề chỉ mang mã TASK.
  assert.equal(codeReviewNoticeTitle({ code: "TASK-0360", name: "Sửa nút lưu", sub: false }), "Chờ bạn duyệt code: TASK-0360 Sửa nút lưu");
  assert.equal(codeReviewNoticeTitle({ code: "TASK-0360", name: "Nút lưu trên điện thoại", sub: true }), "Chờ bạn duyệt code: TASK-0360 › Nút lưu trên điện thoại");
  assert.equal(codeReviewNoticeTitle({ code: null, name: "Sửa nút lưu", sub: false }), "Chờ bạn duyệt code: Sửa nút lưu");
  assert.equal(codeReviewNoticeTitle({ code: "TASK-0360", name: "x".repeat(400), sub: false }).length, 255);
  assert.equal(needsHumanNoticeTitle({ code: "TASK-0360", name: "Sửa nút lưu", sub: false }), "Cần người xử lý: TASK-0360 Sửa nút lưu");
  assert.equal(needsHumanNoticeTitle({ code: "TASK-0360", name: "Việc con", sub: true }), "Cần người xử lý: TASK-0360 › Việc con");
  assert.equal(needsHumanNoticeTitle({ code: null, name: "Sửa nút lưu", sub: false }), "Cần người xử lý: Sửa nút lưu");
  assert.equal(planProposalNoticeTitle(3, "Ra mắt app"), "Agent PO đề xuất 3 việc chờ bạn duyệt — Ra mắt app");
});

test("nhắc hằng ngày: tổng + câu tóm tắt bỏ phần bằng 0; không có việc → null", () => {
  assert.equal(waitingTotal({ codeReview: 2, needsHuman: 1, planProposals: 4 }), 7);
  assert.equal(
    waitingSummaryTitle({ codeReview: 2, needsHuman: 1, planProposals: 4 }),
    "Bạn có 7 việc đang chờ: 2 duyệt code · 1 cần người · 4 việc PO đề xuất",
  );
  assert.equal(waitingSummaryTitle({ codeReview: 0, needsHuman: 3, planProposals: 0 }), "Bạn có 3 việc đang chờ: 3 cần người");
  assert.equal(waitingSummaryTitle({ codeReview: 0, needsHuman: 0, planProposals: 0 }), null);
});

test("nhắc hằng ngày: chỉ từ 08:00 giờ VN, khoá theo người + ngày VN", () => {
  // 00:59 UTC = 07:59 VN → chưa tới giờ.
  assert.equal(waitingReminderKey("u1", new Date("2026-11-18T00:59:00Z")), null);
  assert.equal(waitingReminderKey("u1", new Date("2026-11-18T01:00:00Z")), "cho-toi:u1:2026-11-18");
  // 17:30 UTC ngày 18 = 00:30 VN ngày 19 → chưa tới 08:00 của ngày 19.
  assert.equal(waitingReminderKey("u1", new Date("2026-11-18T17:30:00Z")), null);
  assert.equal(waitingReminderKey("u1", new Date("2026-11-19T02:00:00Z")), "cho-toi:u1:2026-11-19");
});

test("đã chờ bao lâu: phút / giờ / ngày", () => {
  const now = new Date("2026-11-18T10:00:00Z");
  assert.equal(waitingAgeLabel(new Date("2026-11-18T09:59:30Z"), now), "vừa xong");
  assert.equal(waitingAgeLabel(new Date("2026-11-18T09:15:00Z"), now), "45 phút");
  assert.equal(waitingAgeLabel(new Date("2026-11-18T07:00:00Z"), now), "3 giờ");
  assert.equal(waitingAgeLabel(new Date("2026-11-13T09:00:00Z"), now), "5 ngày");
  assert.equal(waitingAgeLabel(new Date("2026-11-18T11:00:00Z"), now), "vừa xong");
});

test("việc PO đề xuất gom theo dự án: số việc, chờ từ việc cũ nhất, dự án của mình (PIC) đánh dấu mine; bỏ việc không thuộc dự án đã nạp", () => {
  const projects = [
    { id: "p1", name: "App", spaceId: "s1", spaceName: "Execution", ownerId: "u-pic" },
    { id: "p2", name: "Web", spaceId: "s1", spaceName: "Execution", ownerId: "u-other" },
  ];
  const items = [
    { projectId: "p1", createdAt: new Date("2026-11-10T00:00:00Z") },
    { projectId: "p1", createdAt: new Date("2026-11-08T00:00:00Z") },
    { projectId: "p2", createdAt: new Date("2026-11-12T00:00:00Z") },
    { projectId: "p9", createdAt: new Date("2026-11-01T00:00:00Z") },
    { projectId: null, createdAt: new Date("2026-11-01T00:00:00Z") },
  ];
  const groups = groupPlanProposals(projects, items, "u-pic");
  assert.deepEqual(
    groups.map((g) => [g.projectId, g.count, g.since.toISOString().slice(0, 10), g.mine]),
    [
      ["p1", 2, "2026-11-08", true],
      ["p2", 1, "2026-11-12", false],
    ],
  );
});
