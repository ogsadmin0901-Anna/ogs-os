import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SCENARIO_INPUTS, RADAR_ROLE_KEYS, type RadarRoleMapping } from "@/lib/ceo/radar-model";
import { pendingHoursOf } from "@/lib/attendance/ot-model";
import {
  attendanceMonths,
  attendancePct,
  barWidth,
  buildPeopleView,
  countsForAttendance,
  mappedGroups,
  roleKeyOfEmployee,
  roleMappingOf,
  roleStatusOf,
  scenarioRoleCounts,
  standardDaysUntil,
  sumOtMonths,
} from "@/lib/ceo/people-model";

// OGS-343 — Tab 6 «Nhân sự & Năng lực»: Trạng thái theo vai, cộng OT theo kỳ, Chuyên cần, gán vai, không lộ lương.

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const mapping = (patch: Partial<RadarRoleMapping>): RadarRoleMapping =>
  ({ ...Object.fromEntries(RADAR_ROLE_KEYS.map((k) => [k, { levelId: null, jobTitleId: null }])), ...patch }) as RadarRoleMapping;

const counts = (patch: Partial<Record<(typeof RADAR_ROLE_KEYS)[number], number>>) =>
  ({ ...Object.fromEntries(RADAR_ROLE_KEYS.map((k) => [k, 0])), ...patch }) as Record<(typeof RADAR_ROLE_KEYS)[number], number>;

test("AC3: Actual 3 / Budget 4 → Thiếu 1; Actual ≥ Budget → Ổn; không có Budget → Chưa đủ dữ liệu", () => {
  assert.deepEqual(roleStatusOf(3, 4), { kind: "short", missing: 1 });
  assert.deepEqual(roleStatusOf(4, 4), { kind: "ok" });
  assert.deepEqual(roleStatusOf(5, 4), { kind: "ok" });
  assert.deepEqual(roleStatusOf(0, 0), { kind: "ok" });
  assert.deepEqual(roleStatusOf(3, null), { kind: "noData" });
});

test("gán vai: mọi ô đã gán phải trùng; khớp 2 ô thắng khớp 1 ô; mỗi người 1 vai; vai chưa gán không khớp ai", () => {
  const m = mapping({
    manager1: { levelId: "L-mgr", jobTitleId: null },
    manager2: { levelId: "L-mgr", jobTitleId: "T-lead" },
    juniorExec: { levelId: "L-jr", jobTitleId: null },
    finance: { levelId: null, jobTitleId: "T-acc" },
  });
  assert.equal(roleKeyOfEmployee({ levelId: "L-mgr", jobTitleId: "T-x" }, m), "manager1");
  assert.equal(roleKeyOfEmployee({ levelId: "L-mgr", jobTitleId: "T-lead" }, m), "manager2");
  assert.equal(roleKeyOfEmployee({ levelId: "L-jr", jobTitleId: "T-acc" }, m), "juniorExec"); // cùng mức 1 ô → thứ tự vai
  assert.equal(roleKeyOfEmployee({ levelId: null, jobTitleId: "T-acc" }, m), "finance");
  assert.equal(roleKeyOfEmployee({ levelId: "L-other", jobTitleId: null }, m), null);
  assert.equal(roleKeyOfEmployee({ levelId: null, jobTitleId: null }, mapping({})), null);
  assert.deepEqual(mappedGroups(m), ["manager", "juniorExec", "finance"]);
  assert.deepEqual(mappedGroups(mapping({})), []);
  // JSON hỏng / chưa có dòng → chưa gán vai nào.
  assert.deepEqual(mappedGroups(roleMappingOf(null)), []);
  assert.deepEqual(mappedGroups(roleMappingOf({ manager1: 3 })), []);
  assert.equal(roleMappingOf(m).finance.jobTitleId, "T-acc");
});

test("Budget: chỉ lấy số người theo vai của kịch bản Base, không lấy lương; dữ liệu hỏng → null (không lấy số giả)", () => {
  const c = scenarioRoleCounts(DEFAULT_SCENARIO_INPUTS)!;
  assert.equal(c.juniorExec, DEFAULT_SCENARIO_INPUTS.roles.juniorExec.count);
  assert.deepEqual(Object.keys(c).sort(), [...RADAR_ROLE_KEYS].sort());
  for (const v of Object.values(c)) assert.equal(typeof v, "number");
  assert.equal(JSON.stringify(c).includes(String(DEFAULT_SCENARIO_INPUTS.roles.ceo.gross)), false);
  assert.equal(scenarioRoleCounts(null), null);
  assert.equal(scenarioRoleCounts({ roles: {} }), null);
});

test("AC1: OT của kỳ = cộng các tháng (theo phần trăm giờ, không lệch số lẻ)", () => {
  const sum = sumOtMonths([
    { approvedHours: 0.1, pendingHours: 1.25, pendingCount: 1 },
    { approvedHours: 0.2, pendingHours: 0, pendingCount: 0 },
    { approvedHours: 10.33, pendingHours: 2.5, pendingCount: 2 },
  ]);
  assert.deepEqual(sum, { approvedHours: 10.63, pendingHours: 3.75, pendingCount: 3 });
  assert.deepEqual(sumOtMonths([]), { approvedHours: 0, pendingHours: 0, pendingCount: 0 });
});

test("giờ phiếu đang chờ: chỉ trạng thái Chờ Manager / HR / CEO của người có trong báo cáo", () => {
  const rows = [
    { userId: "u1", hours: 2, status: "pending_mgr" },
    { userId: "u1", hours: 1.5, status: "pending_ceo" },
    { userId: "u2", hours: 3, status: "pending_hr" },
    { userId: "u1", hours: 4, status: "approved" },
    { userId: "u1", hours: 5, status: "returned" },
    { userId: "bot", hours: 9, status: "pending_mgr" },
  ];
  assert.equal(pendingHoursOf(rows, new Set(["u1", "u2"])), 6.5);
  assert.equal(pendingHoursOf(rows, new Set()), 0);
});

test("Chuyên cần: Σ công thực tế ÷ Σ công chuẩn; không có chấm công → null; Freelancer / chưa có tài khoản không tính", () => {
  assert.equal(attendancePct([{ std: 20, worked: 18 }, { std: 20, worked: 20 }]), 95);
  assert.equal(attendancePct([{ std: 20, worked: 0 }]), null);
  assert.equal(attendancePct([]), null);
  assert.equal(attendancePct([{ std: null, worked: 3 }, { std: 10, worked: 5 }]), 50);
  assert.equal(attendancePct([{ std: 0, worked: 0 }]), null);
  assert.equal(attendancePct([{ std: 2, worked: 3 }]), 100);
  assert.equal(countsForAttendance({ userId: "u1", employeeTypeName: "Full time" }), true);
  assert.equal(countsForAttendance({ userId: "u1", employeeTypeName: null }), true);
  assert.equal(countsForAttendance({ userId: "u1", employeeTypeName: " freelancer " }), false);
  assert.equal(countsForAttendance({ userId: null, employeeTypeName: "Full time" }), false);
});

test("Chuyên cần: chỉ các tháng đã tới; tháng hiện tại tính công chuẩn tới hôm nay (trừ T7 / CN, lễ đã xác nhận)", () => {
  assert.deepEqual(attendanceMonths(["2026-11", "2026-12", "2027-01"], "2026-12-28"), ["2026-11", "2026-12"]);
  assert.deepEqual(attendanceMonths(["2027-01"], "2026-12-28"), []);
  // 12/2026: 01 là thứ Ba. Tới hết 04/12 (thứ Sáu) = 4 ngày làm việc; trừ lễ 02/12 → 3.
  assert.equal(standardDaysUntil("2026-12", "2026-12-04", [1, 2, 3, 4, 5], new Set()), 4);
  assert.equal(standardDaysUntil("2026-12", "2026-12-04", [1, 2, 3, 4, 5], new Set(["2026-12-02"])), 3);
  assert.equal(standardDaysUntil("2026-12", "2026-12-06", [1, 2, 3, 4, 5], new Set()), 4);
});

test("buildPeopleView: Actual / Budget, tổng thiếu, vai đã gán, nhân viên chưa gán vai; AC4 không có số giả", () => {
  const m = mapping({ manager1: { levelId: "L-mgr", jobTitleId: null }, juniorExec: { levelId: "L-jr", jobTitleId: null } });
  const employees = [
    { levelId: "L-mgr", jobTitleId: null },
    { levelId: "L-jr", jobTitleId: null },
    { levelId: "L-jr", jobTitleId: null },
    { levelId: "L-jr", jobTitleId: null },
    { levelId: null, jobTitleId: null },
  ];
  const v = buildPeopleView({
    year: 2027,
    mapping: m,
    budgetCounts: counts({ manager1: 1, manager2: 1, juniorExec: 4, ceo: 1 }),
    employees,
    otMonths: [{ approvedHours: 3, pendingHours: 1, pendingCount: 1 }],
    attendanceCells: [{ std: 10, worked: 9 }],
  });
  assert.deepEqual(
    v.roles.map((r) => [r.group, r.actual, r.budget, r.status.kind]),
    [
      ["manager", 1, 2, "short"],
      ["juniorExec", 3, 4, "short"],
    ],
  );
  // AC8: KPI = tổng cột Actual / Budget của bảng (1+3 / 2+4). Không đếm người chưa gán vai, không cộng Budget của vai chưa gán (ceo: 1).
  assert.deepEqual(v.headcount, { actual: 4, budget: 6, pct: (4 / 6) * 100 });
  assert.equal(v.headcount.actual, v.roles.reduce((s, r) => s + r.actual, 0));
  assert.equal(v.headcount.budget, v.roles.reduce((s, r) => s + (r.budget ?? 0), 0));
  assert.equal(v.shortage, 2);
  assert.equal(v.unassigned, 1);
  assert.deepEqual(v.unmappedGroups, ["seniorExec", "intern", "finance", "ceo"]);
  assert.deepEqual(v.ot, { approvedHours: 3, pendingHours: 1, pendingCount: 1, months: 1 });
  assert.equal(v.attendancePct, 90);
  // Không có trường Capacity / FTE / Workload / Nghỉ phép nào mang số (màn ghi «Chưa có dữ liệu»), không có tiền.
  assert.doesNotMatch(JSON.stringify(v), /capacity|fte|workload|leave|gross|salary|money|amount/i);

  const none = buildPeopleView({ year: 2027, mapping: mapping({}), budgetCounts: null, employees, otMonths: [], attendanceCells: [] });
  assert.equal(none.hasBudget, false);
  assert.deepEqual(none.headcount, { actual: 0, budget: null, pct: null });
  assert.equal(none.shortage, null);
  assert.deepEqual(none.roles, []);
  assert.equal(none.attendancePct, null);
  assert.equal(barWidth(140), 100);
  assert.equal(barWidth(null), 0);
});

test("AC8: vai chưa gán nhưng Base có số không vào mẫu số KPI; người không khớp vai không vào tử số", () => {
  const m = mapping({ seniorExec: { levelId: "L-sr", jobTitleId: null } });
  const v = buildPeopleView({
    year: 2027,
    mapping: m,
    budgetCounts: counts({ seniorExec: 2, finance: 3, intern: 5 }),
    employees: [
      { levelId: "L-sr", jobTitleId: null },
      { levelId: "L-sr", jobTitleId: null },
      { levelId: "L-sr", jobTitleId: null },
      { levelId: "L-other", jobTitleId: null },
    ],
    otMonths: [],
    attendanceCells: [],
  });
  assert.deepEqual(v.roles.map((r) => [r.group, r.actual, r.budget, r.status.kind]), [["seniorExec", 3, 2, "ok"]]);
  assert.deepEqual(v.headcount, { actual: 3, budget: 2, pct: 150 });
  assert.equal(v.shortage, 0);
  assert.equal(v.unassigned, 1);
});

test("AC2 + AC7: phần nạp số Tab 6 không truy vấn bảng lương / hồ sơ nhạy cảm, không ghi DB; màn không có nút sửa dữ liệu nhân sự", () => {
  const server = read("src/lib/ceo/people-server.ts").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(server, /salar|EmployeeSalary|employeeSalary|personal|contracts?\b|taxInsurance|gross/i);
  assert.doesNotMatch(server, /\.(create|createMany|update|updateMany|upsert|delete|deleteMany|\$executeRaw)\(/);
  assert.match(server, /await assertCeoRadar\(session\);\s*const today/);
  const model = read("src/lib/ceo/people-model.ts").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(model, /salar/i);
  const view = read("src/components/ceo/people/people-view.tsx");
  assert.doesNotMatch(view, /<form|<input|<textarea|onSubmit|fetch\(|method: "(POST|PUT|PATCH|DELETE)"/);
  // Báo cáo OT đặt nguyên, không có nút Khoá kỳ ở tab CEO.
  assert.match(read("src/components/ceo/people/ceo-people-tab.tsx"), /<OtReportPanel[^>]*canLock=\{false\}/);
});

test("AC6: tab people vẫn sau cổng quyền CEO của trang (CSS Tab 6: people-css.test.ts)", () => {
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  assert.ok(page.includes('<div className="ceo-people" data-ceo-people>'));
  assert.ok(page.indexOf("if (!(await canUseCeoRadar(session))) forbidden();") < page.indexOf('if (tab === "people")'));
});
