import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CEO_TABS_UNDER_CONSTRUCTION } from "@/lib/ceo/goal-business-model";
import { bizMessages } from "@/lib/ceo/goal-business-i18n";
import {
  OT_EXPORT_COLUMNS,
  buildReportRows,
  exportRowOf,
  mostCommonValue,
  pendingCountByUser,
  reportSummaryOf,
  sumApprovedHours,
  type OtReportRow,
} from "./ot-model";

// OGS-193: tab Chấm công & OT của Tổng quan CEO — 4 thẻ trên màn Báo cáo dùng chung, tiêu đề có kỳ, ghi chú Mockup, quyền.

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const MOCKUP_NOTE =
  "Tự tổng hợp từ giờ vào ca / ra ca và phiếu OT đã duyệt đủ 3 cấp. Cột theo file HR Master (tab 04 Attendance, 05 Timesheet Import). Tiền OT không hiện ở đây, tính trong bảng lương có quyền riêng.";

const employees = [
  { id: "e1", code: "EMP001", fullName: "An", userId: "u1", departmentName: "Sales" },
  { id: "e2", code: "EMP002", fullName: "Bình", userId: "u2", departmentName: "Sales" },
  { id: "e3", code: "EMP003", fullName: "Cường", userId: "u3", departmentName: "Sales" },
];

test("AC1: phiếu Chờ CEO không vào Giờ OT đã duyệt mà đếm ở Phiếu OT đang chờ; phiếu Đã duyệt cộng đúng loại ngày; Trả sửa bỏ qua", () => {
  const reqs = [
    { userId: "u1", otType: "weekday", hours: 2, status: "approved" },
    { userId: "u1", otType: "weekend", hours: 3.5, status: "approved" },
    { userId: "u2", otType: "holiday", hours: 1.25, status: "approved" },
    { userId: "u2", otType: "weekday", hours: 4, status: "pending_ceo" },
    { userId: "u3", otType: "weekday", hours: 1, status: "pending_mgr" },
    { userId: "u3", otType: "weekend", hours: 1, status: "pending_hr" },
    { userId: "u3", otType: "holiday", hours: 8, status: "returned" },
  ];
  const rows = buildReportRows({ employees, sums: sumApprovedHours(reqs), sumsBy: "user", pending: pendingCountByUser(reqs) });
  const byId = new Map(rows.map((r) => [r.emp_id, r]));
  assert.deepEqual([byId.get("EMP001")!.ot_weekday_h, byId.get("EMP001")!.ot_weekend_h, byId.get("EMP001")!.ot_holiday_h], [2, 3.5, 0]);
  assert.deepEqual([byId.get("EMP002")!.ot_weekday_h, byId.get("EMP002")!.ot_holiday_h], [0, 1.25]);
  const pendingTotal = rows.reduce((n, r) => n + r.pending_count, 0);
  const summary = reportSummaryOf({ rows, late_count: 0, pending_total: pendingTotal });
  assert.equal(summary.ot_approved_h, 6.75, "chỉ phiếu Đã duyệt (2 + 3,5 + 1,25)");
  assert.equal(summary.pending_total, 3, "Chờ Manager + Chờ HR + Chờ CEO, không đếm Trả sửa");
  assert.equal(summary.late_count, 0, "0 thật vẫn là 0");
});

test("AC6: Công chuẩn kỳ — mọi dòng chưa có số → null (màn hiện 'Chưa có'); có số → số gặp nhiều nhất", () => {
  const rows = buildReportRows({ employees, sums: new Map(), sumsBy: "user", pending: new Map() });
  assert.equal(reportSummaryOf({ rows, late_count: 2, pending_total: 0 }).std_days, null);
  assert.equal(mostCommonValue([]), null);
  assert.equal(mostCommonValue([null, null]), null);
  assert.equal(mostCommonValue([22, 26, 22, null]), 22);
  assert.equal(mostCommonValue([22, 26]), 26, "bằng lượt lấy số lớn hơn");
  const withStd: OtReportRow[] = rows.map((r, i) => ({ ...r, std_days: i === 0 ? 24 : 26 }));
  assert.equal(reportSummaryOf({ rows: withStd, late_count: 0, pending_total: 0 }).std_days, 26);
});

test("AC2 / AC3: Excel giữ đúng 12 cột, không có số vào trễ hay cột tiền", () => {
  assert.equal(OT_EXPORT_COLUMNS.length, 12);
  const row = buildReportRows({ employees, sums: new Map(), sumsBy: "user", pending: new Map() })[0];
  assert.equal(exportRowOf("2026-12", row).length, 12);
  const exportRoute = read("src/app/api/v1/attendance/ot/report/export/route.ts");
  assert.match(exportRoute, /otReportForExport\(actor, \{ period: q\.get\("period"\), department: q\.get\("department"\), employee: q\.get\("employee"\) \}, now\)/);
  assert.doesNotMatch(exportRoute, /late/);
  const money = /amount|money|salary|pay|luong|lương|vnd|rate/i;
  for (const k of Object.keys(reportSummaryOf({ rows: [row], late_count: 0, pending_total: 0 }))) assert.doesNotMatch(k, money, k);
});

test("AC7: tab CEO (OGS-337: Nhân sự & Năng lực) dùng ĐÚNG component Báo cáo của /attendance (không có màn thứ hai)", () => {
  assert.equal(CEO_TABS_UNDER_CONSTRUCTION.has("people"), false);
  const ceo = read("src/app/(dashboard)/ceo/page.tsx");
  const att = read("src/app/(dashboard)/attendance/page.tsx");
  const importLine = 'import { OtReportPanel } from "@/components/attendance/ot-report-panel";';
  // OGS-343: tab Nhân sự & Năng lực dựng lại theo mockup Tab 6 — Báo cáo OT đặt NGUYÊN thành 1 khối dưới bảng (ceo-people-tab.tsx), giữ ô
  // Tháng riêng, tab CEO chỉ xem nên không có nút Khoá kỳ.
  const tab = read("src/components/ceo/people/ceo-people-tab.tsx");
  assert.ok(tab.includes(importLine) && att.includes(importLine));
  assert.match(ceo, /if \(tab === "people"\) \{/);
  assert.match(ceo, /<CeoPeopleTab session=\{session\} period=\{period\} \/>/);
  assert.match(tab, /<OtReportPanel currentPeriod=\{monthKey\(currentVnMonth\(new Date\(\)\)\)\} departments=\{departments\} canLock=\{false\} \/>/);
  assert.match(tab, /loadOtDepartmentOptions\(\)/);
  assert.equal((tab.match(/<OtReportPanel/g) ?? []).length, 1);
  assert.doesNotMatch(ceo, /<OtReportPanel/);
});

test("AC4: /ceo?tab=people nằm sau cổng 403 của trang CEO (OGS-337: luật CEO Radar); API báo cáo dùng chung giữ quyền OGS-195", () => {
  const ceo = read("src/app/(dashboard)/ceo/page.tsx");
  const gate = ceo.indexOf("if (!(await canUseCeoRadar(session))) forbidden();");
  assert.ok(gate > 0);
  assert.ok(ceo.indexOf("<CeoPeopleTab ") > gate);
  // OGS-343: component tab kiểm lại cổng CEO Radar trước khi nạp số / vẽ khối Báo cáo OT.
  const tab = read("src/components/ceo/people/ceo-people-tab.tsx");
  const tabGate = tab.indexOf("if (!(await canUseCeoRadar(session))) return <NoAccessScreen />;");
  assert.ok(tabGate > 0);
  for (const load of ["loadPeopleView(", "loadOtDepartmentOptions(", "<OtReportPanel"]) assert.ok(tab.indexOf(load) > tabGate, load);
  const server = read("src/lib/attendance/ot-server.ts");
  const reportOf = server.slice(server.indexOf("async function reportOf"));
  // OGS-423: People / CEO xem cả công ty; quản lý trực tiếp chỉ xem team (kiểm ở máy chủ); người khác 403; Excel chỉ People / CEO.
  const scopeOf = server.slice(server.indexOf("async function reportScopeOf"));
  assert.match(scopeOf.split("\n")[1], /if \(canViewOtReport\(actor\)\) return \{ full: true, scope: null \};/);
  assert.match(scopeOf, /if \(reports\.employeeIds\.length === 0\) throw forbidden\(\);/);
  assert.match(reportOf.split("\n")[1], /const \{ full, scope \} = await reportScopeOf\(actor\);/);
  assert.match(reportOf.split("\n")[2], /if \(requireFull && !full\) throw forbidden\(\);/);
  assert.match(server, /otReport\(actor[^)]*\)[^{]*\{\n\s+const \{ report, userIds, options, days, full, employee \} = await reportOf\(/);
  assert.match(server, /otReportForExport\(actor[^)]*\)[^{]*\{\n\s+return \(await reportOf\(/);
});

test("màn Báo cáo dùng chung: 4 thẻ, tiêu đề có kỳ, ghi chú Mockup dưới bảng OT, nút xuất theo HR Master, đủ vi / en", () => {
  type Report = Record<string, unknown> & { cards: Record<string, string> };
  type Msgs = { components: { attendance: Record<string, unknown> & { ot: { report: Report } } } };
  const vi = JSON.parse(read("messages/vi.json")) as Msgs;
  const en = JSON.parse(read("messages/en.json")) as Msgs;
  const r = vi.components.attendance.ot.report;
  assert.equal(r.attendanceTitle, "Báo cáo chấm công · kỳ {period}");
  assert.equal(r.otTitle, "Báo cáo OT · kỳ {period}");
  assert.equal(r.otNote, MOCKUP_NOTE);
  assert.equal(r.export, "Xuất Excel theo file HR Master");
  assert.equal(r.allDepartments, "Tất cả bộ phận");
  assert.equal(r.none, "Chưa có");
  assert.deepEqual(
    [r.cards.stdDays, r.cards.late, r.cards.otApproved, r.cards.pending],
    ["Công chuẩn kỳ", "Vào trễ trong kỳ", "Giờ OT đã duyệt", "Phiếu OT đang chờ"],
  );
  assert.equal(vi.components.attendance.late, "Vào trễ");
  assert.deepEqual(Object.keys(r).sort(), Object.keys(en.components.attendance.ot.report).sort());
  assert.deepEqual(Object.keys(r.cards).sort(), Object.keys(en.components.attendance.ot.report.cards).sort());
  assert.equal(typeof en.components.attendance.late, "string");
  // Mọi khoá màn Báo cáo dùng đều có.
  const panel = read("src/components/attendance/ot-report-panel.tsx");
  for (const m of panel.matchAll(/\bt\("report\.([\w.]+)"/g)) {
    const value = m[1].split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], r);
    assert.equal(typeof value, "string", m[1]);
  }
  assert.match(panel, /t\("report\.attendanceTitle", \{ period \}\)/);
  assert.match(panel, /t\("report\.otTitle", \{ period \}\)/);
  assert.match(panel, /data-ot-report-note/);
  assert.match(panel, /<KpiGrid cols=\{4\}>/);
  // Tiêu đề tab CEO có đủ vi / en.
  assert.ok(bizMessages("vi").header.attendanceSubtitle && bizMessages("en").header.attendanceSubtitle);
});
