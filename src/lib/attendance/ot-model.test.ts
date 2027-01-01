import { test } from "node:test";
import assert from "node:assert/strict";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { DEFAULT_ROLE_GRANTS } from "@/lib/rbac/catalog";
import { V63_ROLES, v63RoleKey, type V63Role } from "@/lib/rbac/v63-model";
import {
  OT_EXPORT_COLUMNS,
  OT_EXPORT_SHEET,
  OT_MSG,
  approveLevelOf,
  buildReportRows,
  canLockOtPeriod,
  canSubmitOt,
  canViewOtReport,
  checkOtBatch,
  otActLevel,
  roleApproveLevelOf,
  clockToDate,
  compareReportRows,
  dateToClock,
  departmentSubtree,
  exportRowOf,
  levelOfStatus,
  otCodeOf,
  otHoursOf,
  overlappingCodes,
  parseClock,
  parseDecideInput,
  parseOtDate,
  parsePeriod,
  pendingCountByUser,
  periodBounds,
  periodOfDate,
  statusAfterApprove,
  sumApprovedHours,
  toOtRequestApi,
  validateOtInput,
  type OtReportRow,
} from "./ot-model";

// OGS-195: phiếu OT — quyền, tính giờ, chống trùng, duyệt 3 cấp theo lô, báo cáo, 12 cột Excel.

const actorOf = (role: V63Role | null, extra: PermissionKey[] = []) => {
  const keys = new Set<string>([...(role ? (DEFAULT_ROLE_GRANTS[v63RoleKey(role)] ?? []) : []), ...extra]);
  return { role, has: (p: PermissionKey) => keys.has(p) };
};

test("AC2: chỉ Commercial Staff gửi OT; Manager, CEO, Finance, People, người chưa có vai bị chặn", () => {
  const allowed = V63_ROLES.filter((r) => canSubmitOt(actorOf(r)));
  // OGS-272 (Thiên An 26/12): Quản lý kinh doanh KHÔNG Gửi OT — kể cả người chuyển từ salesops sang.
  assert.deepEqual(allowed, ["staff"]);
  assert.equal(canSubmitOt(actorOf(null)), false);
  // Có khoá ot.submit (cấp riêng / Admin bypass) mà không phải Staff → vẫn chặn.
  assert.equal(canSubmitOt(actorOf("mgr", ["ot.submit"])), false);
  assert.equal(canSubmitOt(actorOf("ceo", ["ot.submit"])), false);
  assert.equal(canSubmitOt(actorOf(null, ["ot.submit"])), false);
});

test("cấp duyệt theo vai: Manager → mgr, People → hr, CEO → ceo; Staff / Finance không duyệt", () => {
  assert.equal(approveLevelOf(actorOf("mgr")), "mgr");
  assert.equal(approveLevelOf(actorOf("ppl")), "hr");
  assert.equal(approveLevelOf(actorOf("ceo")), "ceo");
  assert.equal(approveLevelOf(actorOf("staff")), null);
  assert.equal(approveLevelOf(actorOf("fin")), null);
  assert.equal(approveLevelOf(actorOf("finppl")), "hr");
  assert.equal(approveLevelOf(actorOf("staff", ["ot.approve"])), null);
});

test("AC9: báo cáo / xuất Excel chỉ People và CEO; khoá kỳ chỉ People", () => {
  // OGS-226: vai gộp Tài chính & Nhân sự qua được mọi chỗ kiểm vai People.
  assert.deepEqual(V63_ROLES.filter((r) => canViewOtReport(actorOf(r))), ["ceo", "ppl", "finppl"]);
  assert.deepEqual(V63_ROLES.filter((r) => canLockOtPeriod(actorOf(r))), ["ppl", "finppl"]);
  assert.equal(canViewOtReport(actorOf("fin", ["ot.report"])), false);
});

test("giờ: HH:MM ↔ phút ↔ cột TIME; số giờ = phút / 60 làm tròn 2 số lẻ", () => {
  assert.equal(parseClock("18:00"), 1080);
  assert.equal(parseClock("07:05:00"), 425);
  assert.equal(parseClock("24:00"), null);
  assert.equal(parseClock("7:00"), null);
  assert.equal(parseClock(1080), null);
  assert.equal(dateToClock(clockToDate(1185)), 1185);
  assert.equal(otHoursOf(1080, 1200), 2);
  assert.equal(otHoursOf(1080, 1100), 0.33);
  assert.equal(otHoursOf(0, 50), 0.83);
});

test("ngày / kỳ: ngày có thật, kỳ YYYY-MM, khoảng ngày của kỳ", () => {
  assert.equal(parseOtDate("2026-02-30"), null);
  assert.equal(parseOtDate("1999-12-01"), null);
  assert.equal(parseOtDate("2026-12-31")?.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(periodOfDate(parseOtDate("2026-12-31")!), "2026-12");
  assert.equal(parsePeriod("2026-12"), "2026-12");
  assert.equal(parsePeriod("2026-13"), null);
  assert.equal(parsePeriod("2026-1"), null);
  const b = periodBounds("2026-12");
  assert.equal(b.gte.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(b.lt.toISOString(), "2027-01-01T00:00:00.000Z");
});

test("AC1: form hợp lệ → máy chủ tự tính giờ, bỏ qua hours client gửi kèm", () => {
  const r = validateOtInput({ ot_date: "2026-12-10", from_time: "18:00", to_time: "20:30", ot_type: "weekday", description: " Chạy live ", hours: 99 });
  assert.ok(r.ok);
  assert.equal(r.hours, 2.5);
  assert.equal(r.value.description, "Chạy live");
  assert.equal("hours" in r.value, false);
});

test("form: đến giờ ≤ từ giờ bị chặn (qua nửa đêm tách 2 phiếu); thiếu nội dung / loại sai bị chặn", () => {
  const base = { ot_date: "2026-12-10", from_time: "18:00", to_time: "20:00", ot_type: "weekend", description: "x" };
  const fail = (patch: Record<string, unknown>) => {
    const r = validateOtInput({ ...base, ...patch });
    return r.ok ? null : r.message;
  };
  assert.equal(fail({}), null);
  assert.equal(fail({ to_time: "18:00" }), OT_MSG.toNotAfterFrom);
  assert.equal(fail({ from_time: "22:00", to_time: "01:00" }), OT_MSG.toNotAfterFrom);
  assert.equal(fail({ description: "   " }), OT_MSG.descriptionRequired);
  assert.equal(fail({ ot_type: "night" }), OT_MSG.typeInvalid);
  assert.equal(fail({ ot_date: "10/12/2026" }), OT_MSG.dateInvalid);
  assert.equal(validateOtInput(null).ok, false);
});

test("AC3: 18:00–20:00 đã có → 19:00–21:00 cùng ngày bị chặn, báo mã phiếu trùng; chạm mép không tính", () => {
  const others = [{ code: "OT-000001", fromMin: 1080, toMin: 1200 }];
  assert.deepEqual(overlappingCodes(others, 1140, 1260), ["OT-000001"]);
  assert.deepEqual(overlappingCodes(others, 1020, 1320), ["OT-000001"]);
  assert.deepEqual(overlappingCodes(others, 1200, 1260), []);
  assert.deepEqual(overlappingCodes(others, 960, 1080), []);
  assert.equal(otCodeOf(1), "OT-000001");
  assert.equal(otCodeOf(1234567), "OT-1234567");
});

test("AC4: luồng Manager → HR → CEO → Đã duyệt", () => {
  assert.equal(levelOfStatus("pending_mgr"), "mgr");
  assert.equal(statusAfterApprove("mgr"), "pending_hr");
  assert.equal(levelOfStatus(statusAfterApprove("mgr")), "hr");
  assert.equal(statusAfterApprove("hr"), "pending_ceo");
  assert.equal(statusAfterApprove("ceo"), "approved");
  assert.equal(levelOfStatus("approved"), null);
  assert.equal(levelOfStatus("returned"), null);
});

test("AC5: lô duyệt — trả sửa lý do trống bị chặn; id trùng gộp; tối đa 200", () => {
  const r = parseDecideInput({ ids: ["a", "b", "a"], decision: "approve", reason: "bỏ qua" });
  assert.ok(r.ok);
  assert.deepEqual(r.value, { ids: ["a", "b"], decision: "approved", reason: null });
  const empty = parseDecideInput({ ids: ["a"], decision: "return", reason: "   " });
  assert.deepEqual(empty, { ok: false, message: OT_MSG.reasonRequired });
  assert.deepEqual(parseDecideInput({ ids: [], decision: "approve" }), { ok: false, message: OT_MSG.pickRows });
  assert.equal(parseDecideInput({ ids: ["a"], decision: "ok" }).ok, false);
  assert.equal(parseDecideInput({ ids: Array.from({ length: 201 }, (_, i) => `id${i}`), decision: "approve" }).ok, false);
  const ret = parseDecideInput({ ids: ["a"], decision: "return", reason: " Sai giờ " });
  assert.ok(ret.ok && ret.value.reason === "Sai giờ");
});

test("AC4 / AC5 / AC11: kiểm lô tất cả hoặc không gì — sai cấp, kỳ khoá, đã đổi trạng thái đều chặn cả lô và nêu mã", () => {
  // OGS-423: cấp Manager = quản lý trực tiếp theo hồ sơ (managerUserId), không theo team / vai.
  const row = (id: string, status: string, period = "2026-12", managerUserId: string | null = "m1", userId = "u1") => ({
    id,
    code: `OT-${id}`,
    status,
    period,
    userId,
    managerUserId,
  });
  const rows = [row("1", "pending_mgr"), row("2", "pending_mgr"), row("3", "pending_mgr")];
  const none = new Set<string>();
  const mgr = { userId: "m1", roleLevel: null };
  const ok = checkOtBatch({ ids: ["1", "2", "3"], rows, actor: mgr, lockedPeriods: none });
  assert.ok(ok.ok && [...ok.levels.values()].every((l) => l === "mgr"));
  // HR / CEO duyệt phiếu Chờ Manager → chặn (403).
  const hr = checkOtBatch({ ids: ["1"], rows, actor: { userId: "h1", roleLevel: "hr" }, lockedPeriods: none });
  assert.ok(!hr.ok && hr.status === 403 && hr.codes[0] === "OT-1");
  assert.equal(checkOtBatch({ ids: ["1"], rows, actor: { userId: "c1", roleLevel: "ceo" }, lockedPeriods: none }).ok, false);
  // Không phải quản lý trực tiếp của người gửi → chặn.
  const other = checkOtBatch({ ids: ["1"], rows, actor: { userId: "m2", roleLevel: null }, lockedPeriods: none });
  assert.ok(!other.ok && other.status === 403);
  // 1 dòng lỗi trong lô → cả lô chặn, nêu đúng mã dòng lỗi.
  const mixed = [row("1", "pending_hr"), row("2", "approved"), row("3", "pending_hr", "2026-11")];
  const hrActor = { userId: "h1", roleLevel: "hr" as const };
  const r = checkOtBatch({ ids: ["1", "2", "3"], rows: mixed, actor: hrActor, lockedPeriods: new Set(["2026-11"]) });
  assert.ok(!r.ok);
  assert.equal(r.status, 409);
  assert.deepEqual(r.codes, ["OT-3"]);
  assert.match(r.message, /OT-3/);
  const changed = checkOtBatch({ ids: ["1", "2"], rows: mixed, actor: hrActor, lockedPeriods: none });
  assert.ok(!changed.ok && changed.codes.join() === "OT-2" && /Không phiếu nào được đổi/.test(changed.message));
  assert.equal(checkOtBatch({ ids: ["x"], rows: mixed, actor: hrActor, lockedPeriods: none }).ok, false);
});

test("OGS-423 AC2 / AC3: quản lý trực tiếp duyệt cấp 1 không cần vai; người gửi không tự duyệt ở cấp nào; lô trộn cấp", () => {
  const base = { period: "2027-01", code: "OT-9" };
  // Quản lý trực tiếp không giữ vai nào vẫn duyệt được cấp Manager.
  assert.equal(otActLevel({ status: "pending_mgr", userId: "u1", managerUserId: "m1" }, { userId: "m1", roleLevel: null }), "mgr");
  // Chưa có quản lý hợp lệ → không ai duyệt được cấp Manager (phiếu nằm lại, vào danh sách lệch).
  assert.equal(otActLevel({ status: "pending_mgr", userId: "u1", managerUserId: null }, { userId: "m1", roleLevel: "hr" }), null);
  // Người gửi là Nhân sự / CEO vẫn không duyệt phiếu của mình.
  assert.equal(otActLevel({ status: "pending_hr", userId: "h1", managerUserId: "m1" }, { userId: "h1", roleLevel: "hr" }), null);
  assert.equal(otActLevel({ status: "pending_ceo", userId: "c1", managerUserId: "m1" }, { userId: "c1", roleLevel: "ceo" }), null);
  const own = checkOtBatch({ ids: ["a"], rows: [{ ...base, id: "a", status: "pending_hr", userId: "h1", managerUserId: "m1" }], actor: { userId: "h1", roleLevel: "hr" }, lockedPeriods: new Set() });
  assert.ok(!own.ok && own.code === "ot_own" && own.status === 403);
  // Nhân sự đồng thời là quản lý trực tiếp: 1 lô gồm phiếu Chờ Manager (người của mình) + Chờ HR.
  const mixed = checkOtBatch({
    ids: ["a", "b"],
    rows: [
      { ...base, id: "a", code: "OT-1", status: "pending_mgr", userId: "u1", managerUserId: "h1" },
      { ...base, id: "b", code: "OT-2", status: "pending_hr", userId: "u2", managerUserId: "m9" },
    ],
    actor: { userId: "h1", roleLevel: "hr" },
    lockedPeriods: new Set(),
  });
  assert.ok(mixed.ok);
  assert.deepEqual([...mixed.levels.entries()], [["a", "mgr"], ["b", "hr"]]);
  // Cấp theo vai bỏ qua vai Quản lý: Quản lý + Tài chính & Nhân sự → hr; chỉ Quản lý → null.
  const has = () => true;
  assert.equal(roleApproveLevelOf({ role: ["mgr", "finppl"], has }), "hr");
  assert.equal(roleApproveLevelOf({ role: ["mgr"], has }), null);
  assert.equal(roleApproveLevelOf({ role: "ceo", has }), "ceo");
  assert.equal(roleApproveLevelOf({ role: "ppl", has: () => false }), null);
});

test("AC7: giờ OT chỉ tính phiếu Đã duyệt; Phiếu đang chờ đếm các phiếu Chờ…", () => {
  const reqs = [
    { userId: "u1", otType: "weekday", hours: 2, status: "approved" },
    { userId: "u1", otType: "weekday", hours: 1.33, status: "approved" },
    { userId: "u1", otType: "weekend", hours: 4, status: "pending_ceo" },
    { userId: "u1", otType: "holiday", hours: 3, status: "returned" },
    { userId: "u2", otType: "holiday", hours: 0.1, status: "approved" },
    { userId: "u2", otType: "holiday", hours: 0.2, status: "approved" },
    { userId: "u2", otType: "weekday", hours: 1, status: "pending_mgr" },
    { userId: "u2", otType: "weekday", hours: 1, status: "pending_hr" },
  ];
  const sums = sumApprovedHours(reqs);
  assert.deepEqual(sums.get("u1"), { weekday: 3.33, weekend: 0, holiday: 0 });
  assert.deepEqual(sums.get("u2"), { weekday: 0, weekend: 0, holiday: 0.3 });
  const pending = pendingCountByUser(reqs);
  assert.equal(pending.get("u1"), 1);
  assert.equal(pending.get("u2"), 2);
  const rows = buildReportRows({
    employees: [
      { id: "e2", code: "EMP010", fullName: "Bình", userId: "u2", departmentName: "Sales" },
      { id: "e1", code: "EMP002", fullName: "An", userId: "u1", departmentName: "Sales" },
      { id: "e3", code: null, fullName: "Cường", userId: null, departmentName: null },
      { id: "e4", code: "FL001", fullName: "Dũng", userId: "u4", departmentName: "Ops" },
    ],
    sums,
    sumsBy: "user",
    pending,
  });
  // Xếp theo Emp_ID (số tự nhiên), chưa có mã xuống cuối nhưng vẫn có dòng.
  assert.deepEqual(rows.map((r) => r.emp_id), ["EMP002", "EMP010", "FL001", null]);
  assert.equal(rows[0].ot_total_h, 3.33);
  assert.equal(rows[0].pending_count, 1);
  assert.equal(rows[3].ot_total_h, 0);
  // Cột chấm công để trống.
  assert.equal(rows[0].worked_days, null);
});

test("kỳ đã khoá: giờ lấy từ bản chốt theo hồ sơ nhân viên", () => {
  const rows = buildReportRows({
    employees: [{ id: "e1", code: "EMP001", fullName: "An", userId: "u1", departmentName: null }],
    sums: new Map([["e1", { weekday: 1.5, weekend: 2, holiday: 0 }]]),
    sumsBy: "employee",
    pending: new Map(),
  });
  assert.equal(rows[0].ot_total_h, 3.5);
});

test("AC7: lọc Bộ phận gồm cả bộ phận con theo Sơ đồ tổ chức", () => {
  const parents = new Map<string, string | null>([
    ["root", null],
    ["sales", "root"],
    ["sales-hn", "sales"],
    ["ops", "root"],
    ["loopA", "loopB"],
    ["loopB", "loopA"],
  ]);
  assert.deepEqual([...departmentSubtree("sales", parents)].sort(), ["sales", "sales-hn"]);
  assert.deepEqual([...departmentSubtree("ops", parents)], ["ops"]);
  assert.deepEqual([...departmentSubtree("loopA", parents)].sort(), ["loopA", "loopB"]);
});

test("AC8: Excel 1 sheet Timesheet Import, đúng 12 cột theo thứ tự tab 05", () => {
  assert.equal(OT_EXPORT_SHEET, "Timesheet Import");
  assert.deepEqual(
    [...OT_EXPORT_COLUMNS],
    [
      "Kỳ / Period",
      "Emp_ID",
      "Họ tên / Name",
      "Công chuẩn / Std days",
      "Công thực tế / Worked days",
      "Nghỉ phép / Paid leave",
      "Nghỉ không phép / Unpaid leave",
      "Ngày PC cơm / Meal days",
      "Giờ OT ngày thường",
      "Giờ OT T7, CN",
      "Giờ OT lễ",
      "Ngày còn trống / Blank days",
    ],
  );
  const row: OtReportRow = {
    emp_key: "e1",
    emp_id: null,
    name: "An",
    department: null,
    std_days: null,
    worked_days: null,
    paid_leave: null,
    unpaid_leave: null,
    meal_days: null,
    blank_days: null,
    ot_weekday_h: 1.5,
    ot_weekend_h: 0,
    ot_holiday_h: 2,
    ot_total_h: 3.5,
    pending_count: 4,
    late_count: null,
    early_count: null,
    missing_out_count: null,
    unmarked_count: null,
    anomaly_count: null,
  };
  const cells = exportRowOf("2026-12", row);
  assert.equal(cells.length, 12);
  assert.deepEqual(cells, ["2026-12", null, "An", null, null, null, null, null, 1.5, 0, 2, null]);
});

test("AC10: không có trường tiền ở cột Excel, dòng báo cáo hay phiếu OT trả về", () => {
  const money = /amount|money|salary|pay|tien|tiền|luong|lương|vnd|rate/i;
  for (const c of OT_EXPORT_COLUMNS) assert.doesNotMatch(c, money, c);
  const api = toOtRequestApi({
    id: "x",
    code: "OT-000001",
    otDate: new Date("2026-12-10T00:00:00Z"),
    fromTime: clockToDate(1080),
    toTime: clockToDate(1200),
    hours: { toString: () => "2.00" },
    otType: "weekday",
    description: "d",
    status: "pending_mgr",
    returnReason: null,
    department: "Sales",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    user: { name: "An" },
  });
  assert.equal(api.hours, 2);
  assert.equal(api.from_time, "18:00");
  assert.equal(api.to_time, "20:00");
  assert.equal(api.ot_date, "2026-12-10");
  for (const k of Object.keys(api)) assert.doesNotMatch(k, money, k);
  const row = buildReportRows({ employees: [{ id: "e", code: "E", fullName: "n", userId: null, departmentName: null }], sums: new Map(), sumsBy: "user", pending: new Map() })[0];
  for (const k of Object.keys(row)) assert.doesNotMatch(k, money, k);
});

test("so dòng: có mã trước, rồi theo tên", () => {
  assert.ok(compareReportRows({ emp_id: "EMP002", name: "b" }, { emp_id: "EMP010", name: "a" }) < 0);
  assert.ok(compareReportRows({ emp_id: null, name: "a" }, { emp_id: "EMP010", name: "b" }) > 0);
  assert.ok(compareReportRows({ emp_id: null, name: "An" }, { emp_id: null, name: "Bình" }) < 0);
});
