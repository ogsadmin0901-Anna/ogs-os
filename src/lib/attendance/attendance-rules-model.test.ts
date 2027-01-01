import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isLateCheckIn, lateConfigFromEnv } from "./attendance-model";
import {
  DEFAULT_WORK_WEEKDAYS,
  RULES_MSG,
  confirmedHolidaySet,
  hasUnconfirmedHoliday,
  holidayYearOptions,
  lateConfigOf,
  parseHolidayInput,
  parseSettingsInput,
  settingsOf,
  standardDaysOf,
  standardDaysOfPeriod,
  standardDaysOfYear,
  workedDaysOf,
  type HolidayLike,
} from "./attendance-rules-model";
import { OT_EXPORT_COLUMNS, buildReportRows, canEditAttendanceSettings, canViewOtReport, exportRowOf, reportSummaryOf } from "./ot-model";
import type { PermissionKey } from "@/lib/rbac/catalog";
import type { V63Role } from "@/lib/rbac/v63-model";

// OGS-246: Quy tắc tính công — công chuẩn, công thực tế, ngày PC cơm, cài đặt, ngày lễ, quyền sửa, lọc bot, bản chốt kỳ.

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");

/** Lịch lễ 2027 sau khi chạy file OGS-215 rồi file OGS-246 (dựng lại từ chính 2 file SQL). */
function seeded2027(): HolidayLike[] {
  const rows = new Map<string, HolidayLike>();
  const insertRe = /\('(hol-[\d-]+)', DATE '([\d-]+)', '[^']*', (\d{4})(?:, '(\w+)', (?:NULL|'[^']*'))?\)/g;
  for (const m of code(read("prisma/sql/2026-12-23-ogs215-ecom-ops.sql")).matchAll(insertRe)) {
    rows.set(m[1], { date: m[2], status: "confirmed", year: Number(m[3]) });
  }
  const sql246 = code(read("prisma/sql/2026-12-24-ogs246-attendance-rules.sql"));
  const upd = /UPDATE "holiday"[\s\S]*?WHERE "id" IN \(([^)]*)\)/.exec(sql246);
  assert.ok(upd, "thiếu câu UPDATE holiday");
  for (const id of upd[1].match(/'[^']+'/g) ?? []) {
    const r = rows.get(id.slice(1, -1));
    assert.ok(r, id);
    rows.set(id.slice(1, -1), { ...r, date: null, status: "unconfirmed" });
  }
  for (const m of sql246.matchAll(insertRe)) if (!rows.has(m[1])) rows.set(m[1], { date: m[2], status: m[4] ?? "confirmed", year: Number(m[3]) });
  return [...rows.values()];
}

const WD = DEFAULT_WORK_WEEKDAYS;

test("AC2: lịch 2027 nạp sẵn + quy tắc mặc định → 02/2027 = 15 (20 − 5 ngày Tết), 09/2027 = 20 (22 − 2)", () => {
  const holidays = seeded2027();
  const confirmed = confirmedHolidaySet(holidays);
  assert.equal(standardDaysOf(2027, 2, WD, new Set()), 20);
  assert.equal(standardDaysOfPeriod("2027-02", WD, confirmed), 15);
  assert.equal(standardDaysOf(2027, 9, WD, new Set()), 22);
  assert.equal(standardDaysOfPeriod("2027-09", WD, confirmed), 20);
  // Đã xác nhận đúng mục 6 (01/05 rơi T7 — luật định, không trừ thêm).
  const confirmed2027 = [...confirmed].filter((d) => d.startsWith("2027")).sort();
  assert.deepEqual(confirmed2027, [
    "2027-01-01",
    "2027-02-04",
    "2027-02-05",
    "2027-02-06",
    "2027-02-07",
    "2027-02-08",
    "2027-02-09",
    "2027-02-10",
    "2027-04-30",
    "2027-05-01",
    "2027-09-02",
    "2027-09-03",
    "2027-09-04",
    "2027-09-05",
  ]);
  // Chưa xác nhận: Giỗ Tổ + Nghỉ bù 1/5 (trống ngày), 24/11.
  const unconfirmed = holidays.filter((h) => h.status === "unconfirmed").map((h) => h.date);
  assert.deepEqual(unconfirmed.sort(), ["2027-11-24", null, null].sort());
  assert.equal(standardDaysOfPeriod("2027-01", WD, confirmed), 20, "01/2027: 21 ngày T2–T6 − Tết Dương lịch");
  assert.equal(standardDaysOfPeriod("2027-04", WD, confirmed), 21, "04/2027: 22 − 30/04 (Giỗ Tổ chưa xác nhận không trừ)");
  assert.equal(standardDaysOfPeriod("2027-05", WD, confirmed), 21, "05/2027: 1/5 rơi T7 không trừ, nghỉ bù chưa xác nhận");
});

test("AC3: 24/11/2027 Chưa xác nhận → 11/2027 = 22; Nhân sự đổi sang Đã xác nhận → 21", () => {
  const holidays = seeded2027();
  assert.equal(standardDaysOfPeriod("2027-11", WD, confirmedHolidaySet(holidays)), 22);
  const after = holidays.map((h) => (h.date === "2027-11-24" ? { ...h, status: "confirmed" } : h));
  assert.equal(standardDaysOfPeriod("2027-11", WD, confirmedHolidaySet(after)), 21);
  assert.equal(hasUnconfirmedHoliday("2027-11", holidays), true);
  assert.equal(hasUnconfirmedHoliday("2027-02", holidays), true, "dòng Chưa xác nhận không có ngày cùng năm → vẫn ghi chú");
  assert.equal(hasUnconfirmedHoliday("2026-12", holidays), false);
  assert.equal(hasUnconfirmedHoliday("2027-11", [{ date: "2027-11-24", status: "confirmed", year: 2027 }]), false);
  const months = standardDaysOfYear(2027, WD, confirmedHolidaySet(holidays));
  assert.equal(months.length, 12);
  assert.deepEqual(months[1], { period: "2027-02", days: 15 });
  assert.deepEqual(months[10], { period: "2027-11", days: 22 });
});

test("AC4: Check IN 10 ngày T2–T6 không phải lễ + 1 ngày T7 → Công thực tế 10, Ngày PC cơm 10; lễ / ngoài kỳ / trùng ngày không tính", () => {
  const confirmed = confirmedHolidaySet(seeded2027());
  // 03/2027: T2 01/03 … T6 12/03 = 10 ngày làm việc; 06/03 là T7.
  const dates = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-08", "2027-03-09", "2027-03-10", "2027-03-11", "2027-03-12", "2027-03-06"];
  assert.deepEqual(workedDaysOf(dates, "2027-03", WD, confirmed), { worked: 10, meal: 10 });
  assert.deepEqual(workedDaysOf(["2027-02-04", "2027-02-11", "2027-02-11", "2027-03-01"], "2027-02", WD, confirmed), { worked: 1, meal: 1 });
  assert.deepEqual(workedDaysOf(["2027-02-07"], "2027-02", WD, confirmed), { worked: 0, meal: 0 }, "CN trong Tết");
  assert.deepEqual(workedDaysOf([], "2027-02", WD, confirmed), { worked: 0, meal: 0 });
  // Ngày lễ Chưa xác nhận vẫn là ngày làm việc → có Check IN thì tính.
  assert.deepEqual(workedDaysOf(["2027-11-24"], "2027-11", WD, confirmed), { worked: 1, meal: 1 });
});

test("AC5: giờ vào ca 08:30 + trễ 30 phút → Check IN 09:05 là Vào trễ (mặc định 09:00 + 30 thì không)", () => {
  const vn = (hhmm: string) => new Date(`2027-03-01T${hhmm}:00+07:00`);
  const parsed = parseSettingsInput({ work_weekdays: [1, 2, 3, 4, 5], shift_start: "08:30", late_grace_minutes: 30, annual_leave_days: 12 });
  assert.ok(parsed.ok);
  const cfg = lateConfigOf(parsed.value);
  assert.deepEqual(cfg, { shiftStartMin: 510, graceMinutes: 30 });
  assert.equal(isLateCheckIn(vn("09:05"), cfg), true);
  assert.equal(isLateCheckIn(vn("09:00"), cfg), false);
  assert.equal(isLateCheckIn(vn("09:05"), lateConfigOf(settingsOf(null))), false);
});

test("cài đặt: chưa có dòng → env làm dự phòng + T2–T6 + phép năm 12; có dòng → theo dòng", () => {
  assert.deepEqual(settingsOf(null), { workWeekdays: [1, 2, 3, 4, 5], shiftStartMin: 540, graceMinutes: 30, shiftEndMin: 1080, annualLeaveDays: 12 });
  const env = lateConfigFromEnv({ ATTENDANCE_SHIFT_START: "08:00", ATTENDANCE_LATE_GRACE_MINUTES: "15" });
  assert.deepEqual(settingsOf(null, env), { workWeekdays: [1, 2, 3, 4, 5], shiftStartMin: 480, graceMinutes: 15, shiftEndMin: 1080, annualLeaveDays: 12 });
  const row = { workWeekdays: [6, 1, 2, 2], shiftStartMin: 510, lateGraceMinutes: 10, annualLeaveDays: 14 };
  assert.deepEqual(settingsOf(row, env), { workWeekdays: [1, 2, 6], shiftStartMin: 510, graceMinutes: 10, shiftEndMin: 1080, annualLeaveDays: 14 });
  assert.equal(settingsOf({ ...row, shiftEndMin: 1050 }, env).shiftEndMin, 1050);
});

test("lưu quy tắc: kiểm từng ô, câu báo rõ", () => {
  const ok = { work_weekdays: [1, 2, 3, 4, 5], shift_start: "09:00", late_grace_minutes: "30", annual_leave_days: "12" };
  const r = parseSettingsInput(ok);
  assert.ok(r.ok && r.value.graceMinutes === 30 && r.value.annualLeaveDays === 12);
  const bad = (patch: Record<string, unknown>) => {
    const p = parseSettingsInput({ ...ok, ...patch });
    return p.ok ? null : [p.field, p.message];
  };
  assert.deepEqual(bad({ work_weekdays: [] }), ["workWeekdays", RULES_MSG.weekdaysRequired]);
  assert.deepEqual(bad({ work_weekdays: [1, 8] }), ["workWeekdays", RULES_MSG.weekdaysRequired]);
  assert.deepEqual(bad({ shift_start: "25:00" }), ["shiftStart", RULES_MSG.shiftStartInvalid]);
  assert.deepEqual(bad({ late_grace_minutes: -1 }), ["graceMinutes", RULES_MSG.graceInvalid]);
  assert.deepEqual(bad({ late_grace_minutes: "2.5" }), ["graceMinutes", RULES_MSG.graceInvalid]);
  assert.deepEqual(bad({ annual_leave_days: 400 }), ["annualLeaveDays", RULES_MSG.annualLeaveInvalid]);
  assert.equal(parseSettingsInput(null).ok, false);
  // OGS-423: giờ ra ca — không gửi thì giữ giờ đang lưu; gửi thì phải đúng dạng và sau giờ vào ca.
  assert.equal(r.ok && r.value.shiftEndMin, undefined);
  const withEnd = parseSettingsInput({ ...ok, shift_end: "18:00" });
  assert.ok(withEnd.ok && withEnd.value.shiftEndMin === 1080);
  assert.deepEqual(bad({ shift_end: "18h" }), ["shiftEnd", RULES_MSG.shiftEndInvalid]);
  assert.deepEqual(bad({ shift_end: "08:00" }), ["shiftEnd", RULES_MSG.shiftEndNotAfterStart]);
});

test("ngày lễ: Đã xác nhận phải có ngày (lỗi ở ô Ngày); Chưa xác nhận được trống ngày, lấy năm gửi lên", () => {
  const confirmedNoDate = parseHolidayInput({ name: "Giỗ Tổ", status: "confirmed", date: "", year: 2027 });
  assert.deepEqual(confirmedNoDate, { ok: false, field: "date", message: RULES_MSG.holidayDateRequired });
  assert.deepEqual(parseHolidayInput({ name: "  Giỗ Tổ  Hùng Vương ", status: "unconfirmed", date: null, year: 2027, note: "" }), {
    ok: true,
    value: { date: null, name: "Giỗ Tổ Hùng Vương", status: "unconfirmed", note: null, year: 2027 },
  });
  const dated = parseHolidayInput({ name: "Tết", status: "confirmed", date: "2028-01-01", year: 2027 });
  assert.ok(dated.ok && dated.value.year === 2028, "có ngày → năm theo ngày");
  assert.deepEqual(parseHolidayInput({ name: "", status: "confirmed", date: "2027-01-01" }), { ok: false, field: "name", message: RULES_MSG.holidayNameRequired });
  assert.equal((parseHolidayInput({ name: "X", status: "confirmed", date: "2027-02-30" }) as { field: string }).field, "date");
  assert.equal((parseHolidayInput({ name: "X", status: "maybe", date: "2027-02-03" }) as { field: string }).field, "status");
  assert.equal((parseHolidayInput({ name: "X", status: "unconfirmed", date: null }) as { field: string }).field, "year");
  assert.deepEqual(holidayYearOptions([2027, 2027], 2026), [2026, 2027]);
  // OGS-286: năm trước 2026 không hiện kể cả khi bảng có ngày lễ năm đó (dữ liệu thử vẫn giữ).
  assert.deepEqual(holidayYearOptions([2023, 2025, 2026], 2026), [2026, 2027]);
});

test("AC6: chỉ CEO, Nhân sự, Tài chính & Nhân sự sửa được; máy chủ kiểm quyền TRƯỚC khi ghi", () => {
  const actor = (role: V63Role | null, perms: PermissionKey[] = ["ot.report"]) => ({ role, has: (p: PermissionKey) => perms.includes(p) });
  for (const role of ["ceo", "ppl", "finppl"] as const) {
    assert.equal(canEditAttendanceSettings(actor(role)), true, role);
    assert.equal(canViewOtReport(actor(role)), true, role);
  }
  for (const role of ["mgr", "staff", "fin", null] as const) assert.equal(canEditAttendanceSettings(actor(role)), false, String(role));
  assert.equal(canEditAttendanceSettings(actor("ppl", [])), false, "thiếu khoá ot.report");
  const server = read("src/lib/attendance/attendance-settings-server.ts");
  for (const fn of ["saveAttendanceSettings", "createHoliday", "updateHoliday", "deleteHoliday"]) {
    const body = server.slice(server.indexOf(`export async function ${fn}(`));
    assert.match(body.split("\n")[1], /^\s+assertEdit\(actor\);$/, `${fn} phải kiểm quyền sửa ngay dòng đầu`);
  }
  for (const fn of ["getAttendanceSettings", "listHolidayYear"]) {
    const body = server.slice(server.indexOf(`export async function ${fn}(`));
    assert.match(body.split("\n")[1], /^\s+assertView\(actor\);$/, fn);
  }
  // Route chỉ gọi hàm máy chủ (không ghi DB trực tiếp), người dùng lấy từ phiên.
  for (const route of ["settings/route.ts", "holidays/route.ts", "holidays/[id]/route.ts"]) {
    const src = read(`src/app/api/v1/attendance/${route}`);
    assert.match(src, /otRoute/);
    assert.doesNotMatch(src, /\bdb\./);
  }
});

test("AC1: báo cáo, ô Vào trễ 'Tất cả bộ phận', Excel và Khoá kỳ không có tài khoản hệ thống (bot vai SYSTEM)", () => {
  const server = read("src/lib/attendance/ot-server.ts");
  assert.match(server, /const humanEmployeeWhere = \(\): Prisma\.EmployeeWhereInput => \(\{ OR: \[\{ userId: null \}, \{ user: \{ is: humanUserWhere\(\) \} \}\] \}\);/);
  const compute = server.slice(server.indexOf("async function computeReport"), server.indexOf("async function countLateInPeriod"));
  assert.match(compute, /AND: \[\n\s+humanEmployeeWhere\(\),/, "danh sách người (cả kỳ đã khoá) lọc bot");
  const late = server.slice(server.indexOf("async function countLateInPeriod"));
  assert.match(late, /everyone \? \{ user: humanUserWhere\(\) \}/);
  assert.match(server, /const everyone = full && report\.department === "all" && employee === "all";/);
  // Khoá kỳ + Excel dùng chung computeReport.
  assert.match(server, /const \{ report \} = await computeReport\(tx, period, "all"\);/);
  assert.match(read("src/lib/system-users.ts"), /role: \{ not: "SYSTEM" \}/);
});

test("AC7 / AC8: Excel có Công chuẩn, Công thực tế, Ngày PC cơm; Nghỉ phép, Nghỉ không phép trống; kỳ đã khoá đọc bản chốt", () => {
  const employees = [
    { id: "e1", code: "EMP001", fullName: "An", userId: "u1", departmentName: null },
    { id: "e2", code: "EMP002", fullName: "Bình", userId: null, departmentName: null },
  ];
  const days = new Map([["u1", { std: 15, worked: 10, meal: 10 }]]);
  const rows = buildReportRows({ employees, sums: new Map(), sumsBy: "user", pending: new Map(), days });
  const cells = exportRowOf("2027-02", rows[0]);
  const col = (name: string) => cells[OT_EXPORT_COLUMNS.indexOf(name as (typeof OT_EXPORT_COLUMNS)[number])];
  assert.equal(col("Công chuẩn / Std days"), 15);
  assert.equal(col("Công thực tế / Worked days"), 10);
  assert.equal(col("Ngày PC cơm / Meal days"), 10);
  assert.equal(col("Nghỉ phép / Paid leave"), null);
  assert.equal(col("Nghỉ không phép / Unpaid leave"), null);
  assert.equal(rows[1].std_days, null, "không có trong map, không truyền missingDays → Chưa có");

  // Kỳ mở: hồ sơ chưa gắn tài khoản (userId = null) vẫn có công chuẩn cả tháng, công thực tế / PC cơm = 0 — cả Excel.
  const open = buildReportRows({ employees, sums: new Map(), sumsBy: "user", pending: new Map(), days, missingDays: { std: 15, worked: 0, meal: 0 } });
  assert.deepEqual([open[0].std_days, open[0].worked_days, open[0].meal_days], [15, 10, 10]);
  assert.deepEqual([open[1].std_days, open[1].worked_days, open[1].meal_days], [15, 0, 0]);
  const noUserCells = exportRowOf("2027-02", open[1]);
  assert.equal(noUserCells[OT_EXPORT_COLUMNS.indexOf("Công chuẩn / Std days")], 15);
  assert.equal(noUserCells[OT_EXPORT_COLUMNS.indexOf("Công thực tế / Worked days")], 0);
  assert.equal(noUserCells[OT_EXPORT_COLUMNS.indexOf("Ngày PC cơm / Meal days")], 0);
  assert.equal(reportSummaryOf({ rows, late_count: 0, pending_total: 0, std_days: 15 }).std_days, 15);
  assert.equal(reportSummaryOf({ rows: [rows[1]], late_count: 0, pending_total: 0, std_days: 20 }).std_days, 20, "thẻ Công chuẩn kỳ lấy số của kỳ");

  const server = read("src/lib/attendance/ot-server.ts");
  const compute = server.slice(server.indexOf("async function computeReport"), server.indexOf("async function countLateInPeriod"));
  // Kỳ đã khoá: số công lấy từ bản chốt, KHÔNG tính lại theo quy tắc mới.
  assert.match(compute, /const open = locked \? null : await computeDays\(client, period, userIds\);/);
  assert.match(compute, /new Map\(snapshot\.map\(\(s\) => \[s\.empId, \{ std: numOrNull\(s\.stdDays\), worked: numOrNull\(s\.workedDays\), meal: numOrNull\(s\.mealDays\) \}\]\)\)/);
  // Kỳ mở mới có missingDays (người chưa gắn tài khoản); kỳ đã khoá không bịa số.
  assert.match(compute, /const missingDays: OtDaySums \| undefined = open \? \{ std: open\.std, worked: 0, meal: 0 \} : undefined;/);
  assert.match(compute, /buildReportRows\(\{[^}]*missingDays, stats: dayStats\?\.stats \}\)/);
  // Khoá kỳ mới lưu 3 cột công vào bản chốt; Nghỉ phép / Nghỉ không phép không ghi.
  const lock = server.slice(server.indexOf("export async function lockOtPeriod"));
  for (const c of ["stdDays", "workedDays", "mealDays"]) assert.match(lock, new RegExp(`${c}: r\\.\\w+ === null \\? null : new Prisma\\.Decimal`));
  assert.doesNotMatch(lock, /paidLeave|unpaidLeave/);
});

test("màn: tab Cài đặt chấm công cạnh Báo cáo, bỏ dòng 'Các cột số sẽ có khi…', có ghi chú ngày lễ chưa xác nhận, đủ vi / en", () => {
  type Msgs = { components: { attendance: Record<string, unknown> & { ot: { report: Record<string, string> } } } };
  const vi = JSON.parse(read("messages/vi.json")) as Msgs;
  const en = JSON.parse(read("messages/en.json")) as Msgs;
  assert.equal(vi.components.attendance.tabSettings, "Cài đặt chấm công");
  assert.equal(vi.components.attendance.ot.report.attendanceNote, undefined);
  assert.equal(vi.components.attendance.ot.report.holidayUnconfirmed, "Có ngày lễ chưa xác nhận — công chuẩn chưa trừ các ngày này.");
  const keys = (o: unknown, prefix = ""): string[] =>
    Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (typeof v === "object" && v ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
  assert.deepEqual(keys(vi.components.attendance.settings).sort(), keys(en.components.attendance.settings).sort());
  const viSettings = vi.components.attendance.settings as { holidays: { monthLine: string; status: Record<string, string> } };
  assert.equal(viSettings.holidays.monthLine, "Công chuẩn tháng {month} = {days}");
  assert.equal(viSettings.holidays.status.unconfirmed, "Chưa xác nhận");
  const panel = read("src/components/attendance/attendance-settings-panel.tsx");
  for (const m of panel.matchAll(/\bt\("([\w.]+)"/g)) {
    const value = m[1].split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], vi.components.attendance.settings);
    assert.equal(typeof value, "string", m[1]);
  }
  assert.match(panel, /tone=\{s === "confirmed" \? "green" : "yellow"\}/);
  const report = read("src/components/attendance/ot-report-panel.tsx");
  assert.doesNotMatch(report, /attendanceNote/);
  assert.match(report, /view\?\.holiday_unconfirmed/);
  const page = read("src/app/(dashboard)/attendance/page.tsx");
  assert.match(page, /tab === "settings" \? \(\n\s+<AttendanceSettingsPanel/);
  // OGS-416: tab 7 của People vẽ thẳng khối Cài đặt chấm công (/hr/attendance?tab=settings) thay cho nút trỏ sang /attendance.
  assert.match(read("src/app/(dashboard)/hr/attendance/page.tsx"), /tab === "settings" \? \(\n\s+<AttendanceSettingsPanel/);
});

test("file SQL OGS-246: chạy lại an toàn, không BEGIN / COMMIT, không lệnh psql; UPDATE khớp mục xem trước", async () => {
  const sql = read("prisma/sql/2026-12-24-ogs246-attendance-rules.sql");
  const c = code(sql);
  assert.doesNotMatch(c, /^\s*(BEGIN|COMMIT)\s*;/im);
  assert.doesNotMatch(sql, /^\s*\\/m);
  assert.doesNotMatch(c, /\b(DELETE|DROP TABLE|TRUNCATE)\b/i);
  for (const m of c.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (?!IF NOT EXISTS)/g)) assert.fail(`thiếu IF NOT EXISTS: ${m[0]}`);
  for (const m of c.matchAll(/ADD CONSTRAINT "(\w+)"/g)) assert.match(c, new RegExp(`conname = '${m[1]}'`), m[1]);
  for (const m of c.matchAll(/ADD COLUMN (?!IF NOT EXISTS)/g)) assert.fail(`thiếu IF NOT EXISTS: ${m[0]}`);
  assert.equal((c.match(/INSERT INTO/g) ?? []).length, (c.match(/ON CONFLICT DO NOTHING;/g) ?? []).length);
  assert.doesNotMatch(c, /INSERT INTO "attendance_settings"/, "không chèn dòng cài đặt — chưa lưu thì dùng env");
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /@@map\("attendance_settings"\)/);
  assert.match(schema, /date\s+DateTime\?\s+@unique @db\.Date/);
  const { OGS246_CONVERSIONS, OGS246_SQL_FILE, OGS246_WHERE } = await import("@/lib/import/data-fix-ogs246");
  const { DATA_FIX_CONVERSIONS, fieldOf } = await import("@/lib/import/data-fix-conversions");
  assert.equal(OGS246_SQL_FILE, "prisma/sql/2026-12-24-ogs246-attendance-rules.sql");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const updates = [...c.matchAll(/UPDATE "holiday"[\s\S]*?WHERE ([\s\S]*?);/g)];
  assert.equal(updates.length, 1);
  assert.equal(norm(updates[0][1]), norm(OGS246_WHERE));
  for (const conv of OGS246_CONVERSIONS) {
    assert.ok(conv.previewOnly && DATA_FIX_CONVERSIONS.includes(conv));
    assert.equal(fieldOf(conv.field.table, conv.field.column), undefined);
    assert.ok(norm(conv.proposalSql).includes(norm(OGS246_WHERE)));
    for (const q of [conv.proposalSql, conv.proposalSqlBeforePush!]) assert.doesNotMatch(q, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
    assert.doesNotMatch(conv.proposalSqlBeforePush!, /"status"/, "trước db push chưa có cột status");
  }
  const rollback = read("prisma/sql/manual/2026-12-24-ogs246-attendance-rules-rollback.sql");
  assert.match(rollback, /DROP TABLE IF EXISTS "attendance_settings";/);
});

test("việc tự sinh (OGS-215) chỉ né ngày lễ Đã xác nhận có ngày", () => {
  const src = read("src/lib/recurrence/recurrence-server.ts");
  assert.match(src, /status: "confirmed", date: \{ not: null \}/);
});
