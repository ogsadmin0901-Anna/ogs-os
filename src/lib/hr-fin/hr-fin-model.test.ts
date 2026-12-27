import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hrFinWorkTypeLabelKey,
  dueDateOf,
  HR_FIN_DEFAULT_TEMPLATES,
  HR_FIN_MSG,
  HR_FIN_WORK_TYPES,
  hasSensitiveNumber,
  hrFinApprovalError,
  hrFinDecisionStatus,
  hrFinPeopleChangeError,
  hrFinSpaceVisibilityWhere,
  hrFinVisibilityWhere,
  isHttpUrl,
  isValidDueRule,
  formatPeriodKey,
  isValidPeriodKey,
  periodKeyChoices,
  isSelectablePeriodKey,
  periodKeyOf,
  workStatusNamespace,
  type HrFinApprovalInput,
} from "./hr-fin-model";

test("4 loại việc + đủ mẫu định kỳ nạp sẵn (spec mục 6), mọi quy tắc hạn hợp lệ", () => {
  assert.deepEqual(HR_FIN_WORK_TYPES.map((t) => t.name), ["Việc HR", "Việc FIN", "Việc định kỳ", "Hồ sơ/Phê duyệt"]);
  const names = HR_FIN_DEFAULT_TEMPLATES.map((t) => t.name);
  for (const name of [
    "Chấm công & chốt công", "Chạy lương", "Nộp BHXH", "Rà hợp đồng sắp hết hạn", "Onboarding", "Offboarding", "Offer letter",
    "Đối soát ngân hàng", "Công nợ phải thu", "Công nợ phải trả", "Xuất hóa đơn", "Thuế GTGT", "Thuế TNCN", "Thuế TNDN",
    "Báo cáo P&L tháng", "Cashflow",
  ]) assert.ok(names.includes(name), name);
  assert.equal(new Set(names).size, names.length);
  for (const t of HR_FIN_DEFAULT_TEMPLATES) assert.ok(isValidDueRule(t), t.name);
  assert.deepEqual(HR_FIN_DEFAULT_TEMPLATES.filter((t) => t.cycle === "ON_DEMAND").map((t) => t.name), ["Onboarding", "Offboarding", "Offer letter"]);
});

test("hạn mặc định theo lệ thường (spec mục 6)", () => {
  const due = (name: string, key: string) => dueDateOf(HR_FIN_DEFAULT_TEMPLATES.find((t) => t.name === name)!, key);
  assert.equal(due("Chấm công & chốt công", "2026-02"), "2026-02-28");
  assert.equal(due("Chạy lương", "2026-12"), "2027-01-05");
  assert.equal(due("Nộp BHXH", "2026-11"), "2026-12-20");
  assert.equal(due("Rà hợp đồng sắp hết hạn", "2026-12"), "2026-12-25");
  assert.equal(due("Xuất hóa đơn", "2026-04"), "2026-04-30");
  assert.equal(due("Thuế GTGT", "2026-Q4"), "2027-01-31");
  assert.equal(due("Thuế GTGT", "2026-Q1"), "2026-04-30");
  assert.equal(due("Thuế TNDN", "2026"), "2027-03-31");
  assert.equal(due("Onboarding", "2026-12"), null);
  // Ngày N lớn hơn số ngày của tháng → ngày cuối tháng.
  assert.equal(dueDateOf({ cycle: "MONTH", dueMonthOffset: 1, dueDay: 31 }, "2026-01"), "2026-02-28");
  assert.equal(dueDateOf({ cycle: "MONTH", dueMonthOffset: 1, dueDay: 5 }, "2026-Q1"), null);
});

test("quy tắc hạn: sai theo chu kỳ bị từ chối", () => {
  assert.equal(isValidDueRule({ cycle: "ON_DEMAND", dueMonthOffset: null, dueDay: null }), true);
  assert.equal(isValidDueRule({ cycle: "ON_DEMAND", dueMonthOffset: 1, dueDay: null }), false);
  assert.equal(isValidDueRule({ cycle: "MONTH", dueMonthOffset: 2, dueDay: 5 }), false);
  assert.equal(isValidDueRule({ cycle: "MONTH", dueMonthOffset: null, dueDay: 5 }), false);
  assert.equal(isValidDueRule({ cycle: "MONTH", dueMonthOffset: 0, dueDay: 32 }), false);
  assert.equal(isValidDueRule({ cycle: "QUARTER", dueMonthOffset: 0, dueDay: null }), false);
  assert.equal(isValidDueRule({ cycle: "YEAR", dueMonthOffset: 13, dueDay: 1 }), false);
  assert.equal(isValidDueRule({ cycle: "YEAR", dueMonthOffset: 12, dueDay: null }), true);
});

test("kỳ: đúng dạng theo loại, kỳ của 1 ngày", () => {
  assert.ok(isValidPeriodKey("MONTH", "2026-12"));
  assert.ok(!isValidPeriodKey("MONTH", "2026-13"));
  assert.ok(isValidPeriodKey("QUARTER", "2026-Q4"));
  assert.ok(!isValidPeriodKey("QUARTER", "2026-Q5"));
  assert.ok(isValidPeriodKey("YEAR", "2026"));
  assert.ok(!isValidPeriodKey("YEAR", "2026-12"));
  assert.equal(periodKeyOf("MONTH", "2026-02-15"), "2026-02");
  assert.equal(periodKeyOf("QUARTER", "2026-11-30"), "2026-Q4");
  assert.equal(periodKeyOf("YEAR", "2026-11-30"), "2026");
});

test("link tài liệu chỉ http/https", () => {
  assert.ok(isHttpUrl("https://drive.google.com/x"));
  assert.ok(isHttpUrl("http://os.ogs.vn/hr/employees"));
  assert.ok(!isHttpUrl("javascript:alert(1)"));
  assert.ok(!isHttpUrl("ftp://x.y"));
  assert.ok(!isHttpUrl("drive.google.com/x"));
  assert.ok(!isHttpUrl("https://a b"));
});

test("cảnh báo số tài khoản / CCCD trong mô tả (AC6)", () => {
  assert.ok(hasSensitiveNumber("STK 0123 4567 8901 của bạn A"));
  assert.ok(hasSensitiveNumber("<p>CCCD 001203004567</p>"));
  assert.ok(hasSensitiveNumber("TK 1903-6655-8899"));
  assert.ok(hasSensitiveNumber("tk&nbsp;123456789"));
  assert.ok(!hasSensitiveNumber("Hạn 2026-12-11, lương tháng 12"));
  assert.ok(!hasSensitiveNumber("Mã 12345678 (8 số)"));
  assert.ok(!hasSensitiveNumber("<p>0123</p><p>4567 8901</p>"));
  assert.ok(!hasSensitiveNumber("12345678901234567890"));
  assert.ok(!hasSensitiveNumber(null));
});

const base: HrFinApprovalInput = {
  fromStatus: "IN_REVIEW",
  toStatus: "DONE",
  statusChanged: true,
  actorId: "CEO",
  actorIsCeo: true,
  assigneeId: "A",
};

test("luật duyệt (OGS-172): việc HR & FIN trình thẳng CEO — chỉ CEO / Quản trị chuyển Chờ duyệt → Hoàn thành", () => {
  assert.equal(hrFinApprovalError(base), null);
  // Người duyệt cũ / chủ space không phải CEO → mất quyền chốt (AC3 của OGS-172).
  assert.equal(hrFinApprovalError({ ...base, actorId: "B", actorIsCeo: false }), HR_FIN_MSG.ceoOnly);
  assert.equal(hrFinApprovalError({ ...base, actorId: "O", actorIsCeo: false }), HR_FIN_MSG.ceoOnly);
  // Người làm không tự duyệt — kể cả CEO / Quản trị (OGS-148 AC2 giữ nguyên).
  assert.equal(hrFinApprovalError({ ...base, actorId: "A" }), HR_FIN_MSG.selfApprove);
  assert.equal(hrFinApprovalError({ ...base, actorId: "A", actorIsCeo: false }), HR_FIN_MSG.selfApprove);
});

test("luật duyệt: vào Hoàn thành chỉ từ Chờ duyệt, kể cả CEO / Quản trị (AC3)", () => {
  assert.equal(hrFinApprovalError({ ...base, fromStatus: "IN_PROGRESS" }), HR_FIN_MSG.onlyFromReview);
  assert.equal(hrFinApprovalError({ ...base, fromStatus: "TODO" }), HR_FIN_MSG.onlyFromReview);
  assert.equal(hrFinApprovalError({ ...base, fromStatus: null }), HR_FIN_MSG.onlyFromReview);
  // Đổi trạng thái khác / không đổi trạng thái → không xét.
  assert.equal(hrFinApprovalError({ ...base, toStatus: "IN_PROGRESS", fromStatus: "IN_REVIEW", actorId: "A" }), null);
  assert.equal(hrFinApprovalError({ ...base, statusChanged: false, fromStatus: "DONE", actorId: "C", actorIsCeo: false }), null);
});

test("nút ở tab Phê duyệt: Duyệt → Hoàn thành, Trả lại → Đang làm", () => {
  assert.equal(hrFinDecisionStatus("approve"), "DONE");
  assert.equal(hrFinDecisionStatus("return"), "IN_PROGRESS");
});

test("không tự đặt mình làm người duyệt / đổi người làm rồi duyệt trong 1 lần lưu (AC2)", () => {
  const change = { currentStatus: "IN_REVIEW", toDone: true, assigneeChanged: false, reviewerChanged: true, actorIsAdmin: false, actorIsOwner: false };
  assert.equal(hrFinPeopleChangeError(change), HR_FIN_MSG.approveSeparately);
  assert.equal(hrFinPeopleChangeError({ ...change, reviewerChanged: false, assigneeChanged: true }), HR_FIN_MSG.approveSeparately);
  // Chủ space cũng phải duyệt riêng; Admin thì được.
  assert.equal(hrFinPeopleChangeError({ ...change, actorIsOwner: true }), HR_FIN_MSG.approveSeparately);
  assert.equal(hrFinPeopleChangeError({ ...change, actorIsAdmin: true }), null);
  // Không đổi người → không xét (luật duyệt lo).
  assert.equal(hrFinPeopleChangeError({ ...change, reviewerChanged: false }), null);
});

test("việc đang Chờ duyệt: chỉ chủ space / Admin đổi người duyệt", () => {
  const change = { currentStatus: "IN_REVIEW", toDone: false, assigneeChanged: false, reviewerChanged: true, actorIsAdmin: false, actorIsOwner: false };
  assert.equal(hrFinPeopleChangeError(change), HR_FIN_MSG.reviewerLocked);
  assert.equal(hrFinPeopleChangeError({ ...change, actorIsOwner: true }), null);
  assert.equal(hrFinPeopleChangeError({ ...change, actorIsAdmin: true }), null);
  // Trạng thái khác: thành viên đổi người duyệt bình thường; đổi người làm lúc Chờ duyệt không bị chặn.
  assert.equal(hrFinPeopleChangeError({ ...change, currentStatus: "IN_PROGRESS" }), null);
  assert.equal(hrFinPeopleChangeError({ ...change, reviewerChanged: false, assigneeChanged: true }), null);
});

test("ai thấy HR_FIN: Admin + thành viên; agent không bao giờ (AC4, AC5)", () => {
  assert.deepEqual(hrFinVisibilityWhere({ userId: "u", isAdmin: true, isAi: false }), {});
  assert.deepEqual(hrFinVisibilityWhere({ userId: "u", isAdmin: false, isAi: false }), {
    OR: [{ spaceId: null }, { space: { type: { not: "HR_FIN" } } }, { space: { members: { some: { userId: "u" } } } }],
  });
  const ai = { OR: [{ spaceId: null }, { space: { type: { not: "HR_FIN" } } }] };
  assert.deepEqual(hrFinVisibilityWhere({ userId: "bot", isAdmin: true, isAi: true }), ai);
  assert.deepEqual(hrFinVisibilityWhere({ userId: "bot", isAdmin: false, isAi: true }), ai);
  assert.deepEqual(hrFinSpaceVisibilityWhere({ userId: "bot", isAdmin: true, isAi: true }), { type: { not: "HR_FIN" } });
  assert.deepEqual(hrFinSpaceVisibilityWhere({ userId: "u", isAdmin: false, isAi: false }), {
    OR: [{ type: { not: "HR_FIN" } }, { members: { some: { userId: "u" } } }],
  });
});

test("OGS-235: nhóm Tài chính thấy thêm việc Finance MÌNH TẠO ở space HR & FIN (không thêm gì khác); agent / Admin không đổi", () => {
  assert.deepEqual(hrFinVisibilityWhere({ userId: "sang", isAdmin: false, isAi: false, finCreator: true }), {
    OR: [
      { spaceId: null },
      { space: { type: { not: "HR_FIN" } } },
      { space: { members: { some: { userId: "sang" } } } },
      { reporterId: "sang", area: "FINANCE", space: { type: "HR_FIN" } },
    ],
  });
  // Agent / MCP: không bao giờ thấy HR & FIN, kể cả khi người nó làm thay có nhóm Tài chính.
  assert.deepEqual(hrFinVisibilityWhere({ userId: "sang", isAdmin: false, isAi: true, finCreator: true }), {
    OR: [{ spaceId: null }, { space: { type: { not: "HR_FIN" } } }],
  });
  // Space HR & FIN vẫn ẩn khỏi menu / danh sách space với người không là thành viên.
  assert.deepEqual(hrFinSpaceVisibilityWhere({ userId: "sang", isAdmin: false, isAi: false, finCreator: true }), {
    OR: [{ type: { not: "HR_FIN" } }, { members: { some: { userId: "sang" } } }],
  });
});

test("tên trạng thái theo loại space", () => {
  assert.equal(workStatusNamespace("HR_FIN"), "common.workStatusHrFin");
  assert.equal(workStatusNamespace("SCRUM"), "common.workStatus");
  assert.equal(workStatusNamespace(null), "common.workStatus");
});

test("kỳ hiển thị + lựa chọn kỳ", () => {
  assert.equal(formatPeriodKey("2026-12"), "12/2026");
  assert.equal(formatPeriodKey("2026-Q4"), "Q4/2026");
  assert.equal(formatPeriodKey("2026"), "2026");
  assert.equal(formatPeriodKey(null), "");
  // OGS-286: không có năm trước 2026.
  assert.deepEqual(periodKeyChoices("YEAR", "2026-12-11"), ["2026", "2027", "2028"]);
  assert.deepEqual(periodKeyChoices("YEAR", "2028-12-11"), ["2026", "2027", "2028", "2029", "2030"]);
  const q = periodKeyChoices("QUARTER", "2026-12-11");
  assert.equal(q.length, 8);
  assert.equal(q[0], "2026-Q1");
  assert.equal(q[7], "2027-Q4");
  assert.equal(periodKeyChoices("QUARTER", "2027-05-01")[0], "2026-Q1");
  assert.equal(isSelectablePeriodKey("2025-Q4"), false);
  assert.equal(isSelectablePeriodKey("2026-01"), true);
});

test("loại việc nạp sẵn hiện theo ngôn ngữ; tên đã đổi / tự thêm giữ nguyên (OGS-167)", () => {
  assert.equal(hrFinWorkTypeLabelKey("Việc HR"), "hr");
  assert.equal(hrFinWorkTypeLabelKey("  việc   fin "), "fin");
  assert.equal(hrFinWorkTypeLabelKey("Việc định kỳ"), "recurring");
  assert.equal(hrFinWorkTypeLabelKey("Hồ sơ/Phê duyệt"), "approval");
  assert.equal(hrFinWorkTypeLabelKey("Việc HR riêng"), null);
  assert.equal(hrFinWorkTypeLabelKey("Task"), null);
});
