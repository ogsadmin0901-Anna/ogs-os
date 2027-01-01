"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Lock } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { MonthPicker } from "@/components/ui/month-picker";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { KpiCard, KpiGrid, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { formatWorkDate } from "@/components/attendance/attendance-today";
import { vnClock } from "@/lib/attendance/attendance-model";
import type { DayDetail } from "@/lib/attendance/attendance-team-model";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { OT_BTN_PRIMARY, OT_BTN_SECONDARY, OtAlert, formatOtHours, otCall, useOtErrorText } from "@/components/attendance/ot-shared";
import { exportFileName, reportSummaryOf, type OtEmployeeOption, type OtReportApi, type OtReportRow } from "@/lib/attendance/ot-model";

// Tab "Báo cáo" (People, CEO — OGS-195, W40): lọc Kỳ (YYYY-MM, mặc định tháng này giờ VN) + Bộ phận (Tất cả / Sơ đồ tổ chức). Bảng Chấm
// công (OGS-246: Công chuẩn, Công thực tế, Ngày PC cơm theo Quy tắc tính công ở tab Cài đặt chấm công; Nghỉ phép / Nghỉ không phép vẫn
// "Chưa có"; kỳ có ngày lễ Chưa xác nhận → ghi chú dưới tiêu đề) + bảng OT (chỉ tính phiếu Đã duyệt; Phiếu đang chờ đếm phiếu
// Chờ…). Xuất Excel đúng bộ lọc (12 cột tab 05 Timesheet Import). Khoá kỳ chỉ People thấy; kỳ đã khoá hiện nhãn "Đã khoá". Không có số tiền.
// OGS-193: DÙNG CHUNG cho /attendance?tab=report và tab CEO /ceo?tab=attendance — 4 thẻ (Công chuẩn kỳ · Vào trễ trong kỳ · Giờ OT đã
// duyệt · Phiếu OT đang chờ), kỳ trong tiêu đề 2 bảng, ghi chú Mockup dưới bảng OT.
// OGS-423: lọc thêm Nhân viên; bảng «Chuyên cần theo người» (ngày công, đi trễ, về sớm, quên Check Out, chưa chấm công, nghỉ phép «Chưa có
// dữ liệu», giờ OT, bất thường); lọc 1 người → bảng từng ngày (ngày không chấm hiện «Chưa chấm công», không coi là Nghỉ). Quản lý trực tiếp
// chỉ thấy người mình quản lý (máy chủ lọc), không có nút Xuất Excel / Khoá kỳ.

const REPORT_URL = "/api/v1/attendance/ot/report";
const EXPORT_URL = "/api/v1/attendance/ot/report/export";
const LOCK_URL = "/api/v1/attendance/ot/period-lock";

export interface OtDepartmentOptionView {
  id: string;
  label: string;
}

export function OtReportPanel({
  currentPeriod,
  departments,
  canLock,
}: {
  currentPeriod: string;
  departments: readonly OtDepartmentOptionView[];
  canLock: boolean;
}) {
  const t = useTranslations("components.attendance.ot");
  const locale = useLocale();
  const errorText = useOtErrorText();
  const [period, setPeriod] = useState(currentPeriod);
  const [department, setDepartment] = useState("all");
  const [employee, setEmployee] = useState("all");
  const [employeeOptions, setEmployeeOptions] = useState<OtEmployeeOption[]>([]);
  const [report, setReport] = useState<OtReportApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [locking, setLocking] = useState(false);
  const seq = useRef(0);

  const query = `period=${encodeURIComponent(period)}&department=${encodeURIComponent(department)}&employee=${encodeURIComponent(employee)}`;

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    const r = await otCall<OtReportApi>(`${REPORT_URL}?${query}`);
    if (mine !== seq.current) return;
    if (r.ok) {
      setReport(r.data);
      // Bản cũ của API (chưa có ô Nhân viên) → giữ danh sách rỗng.
      setEmployeeOptions(r.data.employee_options ?? []);
      setLoadFailed(false);
    } else setLoadFailed(true);
    setLoading(false);
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportExcel = async () => {
    setExporting(true);
    setActionError(null);
    try {
      const res = await fetch(`${EXPORT_URL}?${query}`, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
        setActionError(errorText({ ok: false, status: res.status, message: typeof body?.message === "string" ? body.message : null }));
        return;
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = exportFileName(period);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch {
      setActionError(errorText({ ok: false, status: 0, message: null }));
    } finally {
      setExporting(false);
    }
  };

  const lockPeriod = async () => {
    setLocking(true);
    setActionError(null);
    const r = await otCall<{ period: string }>(LOCK_URL, { method: "POST", body: { period } });
    setLocking(false);
    setLockOpen(false);
    if (!r.ok) {
      setActionError(errorText(r));
      return;
    }
    toast.success(t("report.lockedToast", { period }));
    await load();
  };

  const view =
    report && report.period === period && report.department === department && (report.employee ?? "all") === employee ? report : null;
  const canExport = view ? view.can_export !== false : false;
  const noData = t("report.noData");
  const count = (v: number | null) => <span className="tabular-nums">{v === null ? noData : formatOtHours(v, locale)}</span>;
  const empty = t("empty");
  const none = t("report.none");
  // Cột chấm công không có số → "Chưa có" (không hiện 0 — OGS-193 AC6).
  const blank = (v: number | null) => (v === null ? none : formatOtHours(v, locale));
  const summary = view ? reportSummaryOf(view) : null;
  const hours = (v: number) => <span className="tabular-nums">{formatOtHours(v, locale)}</span>;
  const empId = (r: OtReportRow) => <span className="tabular-nums">{r.emp_id ?? empty}</span>;

  const attendanceColumns: OsColumn<OtReportRow>[] = [
    { key: "period", header: t("report.col.period"), cell: () => <span className="tabular-nums">{period}</span> },
    { key: "empId", header: t("report.col.empId"), cell: empId },
    { key: "name", header: t("report.col.name"), mobile: "title", cell: (r) => r.name },
    { key: "std", header: t("report.col.stdDays"), cell: (r) => blank(r.std_days) },
    { key: "worked", header: t("report.col.workedDays"), cell: (r) => blank(r.worked_days) },
    { key: "paid", header: t("report.col.paidLeave"), cell: (r) => (r.paid_leave === null ? noData : blank(r.paid_leave)) },
    { key: "unpaid", header: t("report.col.unpaidLeave"), cell: (r) => (r.unpaid_leave === null ? noData : blank(r.unpaid_leave)) },
    { key: "meal", header: t("report.col.mealDays"), cell: (r) => blank(r.meal_days) },
  ];
  const otColumns: OsColumn<OtReportRow>[] = [
    { key: "empId", header: t("report.col.empId"), cell: empId },
    { key: "name", header: t("report.col.name"), mobile: "title", cell: (r) => r.name },
    { key: "weekday", header: t("report.col.otWeekday"), cell: (r) => hours(r.ot_weekday_h) },
    { key: "weekend", header: t("report.col.otWeekend"), cell: (r) => hours(r.ot_weekend_h) },
    { key: "holiday", header: t("report.col.otHoliday"), cell: (r) => hours(r.ot_holiday_h) },
    { key: "total", header: t("report.col.otTotal"), cell: (r) => <span className="font-semibold tabular-nums">{formatOtHours(r.ot_total_h, locale)}</span> },
    { key: "pending", header: t("report.col.pending"), cell: (r) => <span className="tabular-nums">{r.pending_count}</span> },
  ];

  const presenceColumns: OsColumn<OtReportRow>[] = [
    { key: "empId", header: t("report.col.empId"), cell: empId },
    { key: "name", header: t("report.col.name"), mobile: "title", cell: (r) => r.name },
    { key: "worked", header: t("report.col.workDays"), cell: (r) => blank(r.worked_days) },
    { key: "late", header: t("report.col.late"), cell: (r) => count(r.late_count) },
    { key: "early", header: t("report.col.early"), cell: (r) => count(r.early_count) },
    { key: "missingOut", header: t("report.col.missingOut"), cell: (r) => count(r.missing_out_count) },
    { key: "unmarked", header: t("report.col.unmarked"), cell: (r) => count(r.unmarked_count) },
    { key: "leave", header: t("report.col.paidLeave"), cell: () => <span className="text-slate-500">{noData}</span> },
    { key: "ot", header: t("report.col.otTotal"), cell: (r) => hours(r.ot_total_h) },
    {
      key: "anomaly",
      header: t("report.col.anomaly"),
      mobile: "status",
      cell: (r) =>
        r.anomaly_count === null ? (
          <span className="text-slate-500">{noData}</span>
        ) : (
          <StatusChip label={formatOtHours(r.anomaly_count, locale)} tone={r.anomaly_count > 0 ? "yellow" : "green"} />
        ),
    },
  ];

  const lockDescription = view && view.pending_total > 0 ? `${t("report.lockDescription")}\n${t("report.lockPending", { count: view.pending_total })}` : t("report.lockDescription");

  const body = (render: (v: OtReportApi) => ReactNode) =>
    view ? (
      view.rows.length === 0 ? (
        <ScreenEmpty title={t("report.empty")} hint={t("report.emptyHint")} />
      ) : (
        render(view)
      )
    ) : loading ? (
      <ScreenLoading variant="table" rows={4} />
    ) : loadFailed ? (
      <ScreenError title={t("report.loadError")} onRetry={() => void load()} />
    ) : null;

  return (
    <div data-ot-panel="report">
      <div className="mb-[var(--os-block-gap)] flex flex-wrap items-center gap-2 rounded-xl border border-os-line bg-os-surface p-3">
        <span className="text-[12px] font-medium text-slate-600">{t("report.period")}</span>
        <MonthPicker value={period} onPick={(m) => setPeriod(m)} />
        <CustomSelect
          variant="filter"
          size="sm"
          label={t("report.department")}
          aria-label={t("report.department")}
          value={department}
          onChange={(v) => {
            setDepartment(v);
            setEmployee("all");
          }}
          options={[{ value: "all", label: t("report.allDepartments") }, ...departments.map((d) => ({ value: d.id, label: d.label }))]}
        />
        <CustomSelect
          variant="filter"
          size="sm"
          label={t("report.employee")}
          aria-label={t("report.employee")}
          value={employee}
          onChange={setEmployee}
          options={[{ value: "all", label: t("report.allEmployees") }, ...employeeOptions.map((e) => ({ value: e.id, label: e.label }))]}
        />
        {view?.scope === "team" && (
          <span data-ot-report-team className="inline-flex h-7 items-center rounded-md bg-os-soft px-2 text-[12px] font-medium text-os-ink">
            {t("report.teamScope")}
          </span>
        )}
        {view?.locked && (
          <span data-ot-period-locked className="inline-flex h-7 items-center gap-1 rounded-md border border-os-line px-2 text-[12px] font-semibold text-os-ink">
            <Lock size={13} aria-hidden />
            {t("report.locked")}
          </span>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {(canExport || !view) && (
            <button type="button" data-ot-export disabled={exporting || !view} aria-busy={exporting || undefined} onClick={() => void exportExcel()} className={OT_BTN_SECONDARY}>
              <Download size={16} aria-hidden />
              {exporting ? t("report.exporting") : t("report.export")}
            </button>
          )}
          {canLock && view && !view.locked && (
            <button type="button" data-ot-lock onClick={() => setLockOpen(true)} className={OT_BTN_PRIMARY}>
              <Lock size={16} aria-hidden />
              {t("report.lock")}
            </button>
          )}
        </div>
      </div>
      {actionError && (
        <div className="mb-3">
          <OtAlert>{actionError}</OtAlert>
        </div>
      )}

      {summary && view && (
        <section data-ot-report-cards aria-label={t("report.cards.label", { period })} className="mb-[var(--os-block-gap)]">
          <KpiGrid cols={4}>
            <KpiCard label={t("report.cards.stdDays")} value={summary.std_days === null ? none : formatOtHours(summary.std_days, locale)} />
            <KpiCard label={t("report.cards.late")} value={formatOtHours(summary.late_count, locale)} />
            <KpiCard
              label={t("report.cards.otApproved")}
              value={formatOtHours(summary.ot_approved_h, locale)}
              hint={view.locked ? t("report.cards.otLockedHint") : undefined}
            />
            <KpiCard label={t("report.cards.pending")} value={formatOtHours(summary.pending_total, locale)} hint={t("report.cards.pendingHint")} />
          </KpiGrid>
        </section>
      )}

      <SectionCard title={t("report.presenceTitle", { period })} subtitle={t("report.presenceNote")}>
        {body((v) => (
          <OsTable columns={presenceColumns} rows={v.rows} rowKey={(r) => r.emp_key} />
        ))}
      </SectionCard>
      {view?.days && <DayTable days={view.days} />}

      <SectionCard
        title={t("report.attendanceTitle", { period })}
        subtitle={
          view?.holiday_unconfirmed ? (
            <span data-ot-holiday-unconfirmed className="text-amber-700">
              {t("report.holidayUnconfirmed")}
            </span>
          ) : undefined
        }
      >
        {body((v) => (
          <OsTable columns={attendanceColumns} rows={v.rows} rowKey={(r) => r.emp_key} />
        ))}
      </SectionCard>
      <SectionCard title={t("report.otTitle", { period })} subtitle={view?.locked ? t("report.lockedNote") : undefined}>
        {body((v) => (
          <OsTable columns={otColumns} rows={v.rows} rowKey={(r) => r.emp_key} />
        ))}
        <p data-ot-report-note className="mt-3 text-[12px] text-os-muted">
          {t("report.otNote")}
        </p>
      </SectionCard>

      <ConfirmDialog
        open={lockOpen}
        title={t("report.lockTitle", { period })}
        description={lockDescription}
        confirmLabel={t("report.lockConfirm")}
        busy={locking}
        busyLabel={t("report.locking")}
        variant="danger"
        onConfirm={() => void lockPeriod()}
        onCancel={() => setLockOpen(false)}
      />
    </div>
  );
}

/** OGS-423 — chi tiết từng ngày của 1 nhân viên: ngày làm việc không chấm → «Chưa chấm công» (không phải Nghỉ, không tính 0). */
function DayTable({ days }: { days: readonly DayDetail[] }) {
  const t = useTranslations("components.attendance.ot.report.day");
  const locale = useLocale();
  const chips = (d: DayDetail): ReactNode[] => {
    const out: ReactNode[] = [];
    if (d.inactive) out.push(<StatusChip key="inactive" label={t("inactive")} tone="gray" />);
    else if (d.unmarked) out.push(<StatusChip key="unmarked" label={t("unmarked")} tone="yellow" />);
    if (d.late) out.push(<StatusChip key="late" label={t("late")} tone="yellow" />);
    if (d.early) out.push(<StatusChip key="early" label={t("early")} tone="yellow" />);
    if (d.missing_out) out.push(<StatusChip key="missing" label={t("missingOut")} tone="red" />);
    if (out.length === 0 && !d.future && d.check_in_at) out.push(<StatusChip key="ok" label={t("ok")} tone="green" />);
    if (out.length === 0 && d.kind !== "workday") out.push(<StatusChip key="off" label={d.kind === "holiday" ? t("holiday") : t("weekend")} tone="gray" />);
    if (out.length === 0 && d.future) out.push(<span key="future" className="text-slate-400">{t("future")}</span>);
    if (out.length === 0) out.push(<span key="today" className="text-slate-500">{t("today")}</span>);
    return out;
  };
  const columns: OsColumn<DayDetail>[] = [
    { key: "date", header: t("date"), mobile: "title", cell: (d) => <span className="capitalize">{formatWorkDate(d.date, locale, "short")}</span> },
    { key: "in", header: t("in"), cell: (d) => <span className="tabular-nums">{vnClock(d.check_in_at) ?? "—"}</span> },
    { key: "out", header: t("out"), cell: (d) => <span className="tabular-nums">{vnClock(d.check_out_at) ?? "—"}</span> },
    { key: "state", header: t("state"), mobile: "status", cell: (d) => <span className="inline-flex flex-wrap gap-1">{chips(d)}</span> },
  ];
  return (
    <SectionCard title={t("title")} subtitle={t("subtitle")}>
      <div data-ot-report-days>
        <OsTable columns={columns} rows={[...days]} rowKey={(d) => d.date} />
      </div>
    </SectionCard>
  );
}
