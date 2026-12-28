import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";
import { humanUserWhere } from "@/lib/system-users";
import { assertCeoRadar } from "@/lib/ceo/radar-server";
import { ceoPeriodRange, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { PLAN_DEFAULT_SCENARIO } from "@/lib/ceo/radar-plan-model";
import { reportSummaryOf } from "@/lib/attendance/ot-model";
import { otMonthReports } from "@/lib/attendance/ot-server";
import { loadAttendanceSettings } from "@/lib/attendance/attendance-config";
import { confirmedHolidaySet } from "@/lib/attendance/attendance-rules-model";
import {
  attendanceMonths,
  buildPeopleView,
  countsForAttendance,
  roleMappingOf,
  scenarioRoleCounts,
  standardDaysUntil,
  type PeopleView,
} from "@/lib/ceo/people-model";

// Tab 6 «Nhân sự & Năng lực» (OGS-343) — đọc DB rồi gọi luật thuần people-model.ts. Server-only, KHÔNG "use server". CHỈ ĐỌC.
//  - Quyền: cổng CEO Radar (assertCeoRadar — CEO V6.3 + khoá ceo.radar) TRƯỚC khi đọc gì.
//  - Nguồn: hồ sơ nhân viên (chỉ Cấp bậc, Chức danh, Loại nhân sự, tài khoản — KHÔNG đọc lương, hợp đồng, thông tin cá nhân), bảng gán vai
//    của Cài đặt Radar, kịch bản Base cùng năm (chỉ số người theo vai), báo cáo Chấm công & OT của từng tháng trong kỳ (ot-server.ts —
//    cùng hàm trang /attendance), Cài đặt chấm công + ngày lễ (công chuẩn tháng hiện tại tới hôm nay).
//  - Không tạo kịch bản Base khi chưa có (khác Tab 1): kỳ chưa có kịch bản → Budget «Chưa có dữ liệu», không lấy số giả mặc định.

const SETTINGS_ID = "company";

export async function loadPeopleView(session: AuthSession, period: CeoPeriod): Promise<PeopleView> {
  await assertCeoRadar(session);
  const today = vnToday();
  const { months } = ceoPeriodRange(period);
  const year = period.year;
  const [settingsRow, scenarioRow, reports, { settings: attendance }, holidayRows] = await Promise.all([
    db.ceoRadarSetting.findUnique({ where: { id: SETTINGS_ID }, select: { roleMapping: true } }),
    db.ceoRadarScenario.findUnique({ where: { year_kind: { year, kind: PLAN_DEFAULT_SCENARIO } }, select: { inputs: true } }),
    otMonthReports(months),
    loadAttendanceSettings(),
    db.holiday.findMany({ where: { year: Number(today.slice(0, 4)) }, select: { date: true, status: true, year: true } }),
  ]);

  // Nhân viên đang làm (Actual) + mọi người có dòng trong báo cáo chấm công của kỳ (kỳ đã khoá có thể có người đã nghỉ) — để biết ai được
  // tính chuyên cần. Không lấy tài khoản hệ thống / bot (như báo cáo OT).
  const reportKeys = [...new Set(reports.flatMap((r) => r.report.rows.map((row) => row.emp_key)))];
  const employees = await db.employee.findMany({
    where: {
      AND: [
        { OR: [{ userId: null }, { user: { is: humanUserWhere() } }] },
        { OR: [{ status: { not: "RESIGNED" } }, ...(reportKeys.length ? [{ id: { in: reportKeys } }] : [])] },
      ],
    },
    select: { id: true, status: true, userId: true, levelId: true, jobTitleId: true, employeeType: { select: { name: true } } },
  });
  const byId = new Map(employees.map((e) => [e.id, e]));

  const holidays = confirmedHolidaySet(
    holidayRows.map((h) => ({ date: h.date ? h.date.toISOString().slice(0, 10) : null, status: h.status, year: h.year })),
  );
  const curMonth = today.slice(0, 7);
  const counted = new Set(attendanceMonths(months, today));
  const attendanceCells = reports.flatMap(({ report }) => {
    if (!counted.has(report.period)) return [];
    // Tháng hiện tại chưa khoá: công chuẩn chỉ tính tới hết hôm nay (báo cáo OT tính cả tháng).
    const stdToDate = !report.locked && report.period === curMonth ? standardDaysUntil(report.period, today, attendance.workWeekdays, holidays) : null;
    return report.rows.flatMap((row) => {
      const e = byId.get(row.emp_key);
      if (!e || !countsForAttendance({ userId: e.userId, employeeTypeName: e.employeeType?.name ?? null })) return [];
      return [{ std: stdToDate ?? row.std_days, worked: row.worked_days }];
    });
  });

  return buildPeopleView({
    year,
    mapping: roleMappingOf(settingsRow?.roleMapping),
    budgetCounts: scenarioRow ? scenarioRoleCounts(scenarioRow.inputs) : null,
    employees: employees.filter((e) => e.status !== "RESIGNED").map((e) => ({ levelId: e.levelId, jobTitleId: e.jobTitleId })),
    otMonths: reports.map(({ report, pendingHours }) => ({
      // Giờ OT đã duyệt = đúng thẻ «Giờ OT đã duyệt» của báo cáo trang /attendance (reportSummaryOf); phiếu chờ = pending_total.
      approvedHours: reportSummaryOf({ rows: report.rows, late_count: 0, pending_total: report.pending_total }).ot_approved_h,
      pendingHours,
      pendingCount: report.pending_total,
    })),
    attendanceCells,
  });
}
