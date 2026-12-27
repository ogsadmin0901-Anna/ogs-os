"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Hourglass } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { useAppLocale } from "@/components/i18n/use-format";
import { PriorityGlyph } from "@/components/spaces/intake/work-item-intake-row-parts";
import { dayOfWeek, formatDayMonth, formatWeekTitle, weekdayShort, type Ymd } from "@/lib/calendar-time";
import { formatLongDate, formatMonthTitle } from "@/lib/calendar-month";
import { STATUS_DOT, isClosedStatus } from "@/lib/work-item-status";
import type { MyWorkEntry } from "@/lib/my-work-types";
import {
  PLAN_PRIORITIES,
  PLAN_PRIORITY_VALUE,
  isPlanPriorityOn,
  togglePlanPriority,
  PLAN_STATUSES,
  MY_WORK_VIEWS,
  PLAN_FILTER_WORKSPACES,
  PLAN_WORKSPACES,
  cellPreview,
  isOverdueEntry,
  isPlanWorkspace,
  monthGrid,
  planRange,
  planRangeShortTitle,
  rangeDays,
  type PlanCounts,
  type PlanFilters,
  type PlanPriority,
  type PlanStatus,
  type MyWorkView,
  type PlanView,
} from "@/lib/my-work-plan-model";
import type { Translate } from "@/i18n/translate";
import { CLIENT_KEY, spaceColor, type MyWorkSpaceRow } from "@/lib/my-work-space-model";
import { PRIORITY_LABEL } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";
import { SpaceDot, useSpaceLabel } from "./my-work-spaces";

// OGS-173 — các khối của kế hoạch Ngày / Tuần / Tháng (tab "Việc của tôi"): thanh chế độ + khoảng trước / sau · 4 ô lọc Tất cả / Chưa
// xong / Hoàn thành / Quá hạn (có số) · lọc ưu tiên P0–P2 + Không gian · thanh tiến độ · lưới Tuần (7 cột T2 → CN) · lịch Tháng (ô:
// số việc + tối đa 3 tên + "+N", bấm ô → Ngày của ngày đó) · nhóm "Chưa có hạn" thu gọn. Luật đếm / lọc: src/lib/my-work-plan-model.ts.
// OGS-187: ô lọc Không gian lấy danh sách Không gian người xem thấy (thêm từng khách, chấm màu) + chỗ cho ô Tìm việc; điện thoại 4 ô số 2×2.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export type PlanLoad = "ready" | "loading" | "error";

// OGS-310: + nút "Focus" (Daily Focus — my-work-focus.tsx) sau Tháng.
const VIEW_LABEL = (t: Translate): Record<MyWorkView, string> => ({ day: t("ngay"), week: t("tuan"), month: t("thang"), focus: t("focus") });

const STEP_LABEL = (t: Translate): Record<PlanView, { prev: string; next: string }> => ({
  day: { prev: t("ngayTruoc"), next: t("ngaySau") },
  week: { prev: t("tuanTruoc"), next: t("tuanSau") },
  month: { prev: t("thangTruoc"), next: t("thangSau") },
});

export const PLAN_STATUS_LABEL = (t: Translate): Record<PlanStatus, string> => ({
  all: t("statusAll"),
  open: t("statusOpen"),
  done: t("statusDone"),
  overdue: t("statusOverdue"),
  cancelled: t("statusCancelled"),
  archived: t("statusArchived"),
});

/** Tiêu đề khoảng đang xem. */
export function planRangeTitle(view: PlanView, anchor: Ymd, locale: "vi" | "en"): string {
  if (view === "day") return formatLongDate(anchor, locale);
  if (view === "week") return formatWeekTitle(planRange("week", anchor).start, locale);
  return formatMonthTitle(anchor, locale);
}

// ---------- Thanh chế độ ----------

export function PlanToolbar({
  view,
  anchor,
  today,
  disabled,
  onView,
  onStep,
  onToday,
  compact = false,
}: {
  view: MyWorkView;
  anchor: Ymd;
  today: Ymd;
  disabled: boolean;
  onView: (view: MyWorkView) => void;
  onStep: (step: -1 | 1) => void;
  onToday: () => void;
  compact?: boolean;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const labels = VIEW_LABEL(t);
  return (
    <div className="flex flex-wrap items-center gap-2" data-plan-toolbar>
      <div
        role="radiogroup"
        aria-label={t("cheDoXem")}
        className={`inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 ${compact ? "w-full" : ""}`}
      >
        {MY_WORK_VIEWS.map((option) => {
          const selected = option === view;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              data-plan-view={option}
              onClick={() => !selected && onView(option)}
              className={`inline-flex ${compact ? "h-10 flex-1" : "h-8"} items-center justify-center rounded-md px-3.5 text-[13px] font-semibold transition-colors ${FOCUS_RING} ${
                selected ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {labels[option]}
            </button>
          );
        })}
      </div>
      {/* Focus luôn là hôm nay — không có khoảng trước / sau. */}
      {view !== "focus" && <PlanStepper view={view} anchor={anchor} today={today} disabled={disabled} onStep={onStep} onToday={onToday} compact={compact} />}
    </div>
  );
}

/**
 * OGS-318 (trang Công việc V3, máy tính): chỉ Ngày / Tuần / Tháng (không Focus) — đặt giữa thanh trên, khoảng trước / sau ở bên trái.
 * ←/→ đổi lựa chọn, chỉ nút đang chọn nhận Tab.
 */
export function PeriodToggle({ value, onChange, disabled = false }: { value: PlanView; onChange: (view: PlanView) => void; disabled?: boolean }) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const labels = VIEW_LABEL(t);
  const views: readonly PlanView[] = ["day", "week", "month"];
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    const next = views[(views.indexOf(value) + (e.key === "ArrowRight" ? 1 : -1) + views.length) % views.length];
    onChange(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-plan-view="${next}"]`)?.focus());
  };
  return (
    <div role="radiogroup" aria-label={t("cheDoXem")} onKeyDown={onKeyDown} className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-100 p-0.5" data-period-toggle>
      {views.map((option) => {
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-plan-view={option}
            disabled={disabled && !selected}
            onClick={() => !selected && onChange(option)}
            className={`inline-flex h-8 items-center justify-center rounded-md px-3.5 text-[13px] font-semibold transition-colors disabled:opacity-60 ${FOCUS_RING} ${
              selected ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {labels[option]}
          </button>
        );
      })}
    </div>
  );
}

/** Khoảng trước / sau + tiêu đề khoảng + nút về hôm nay (chế độ Ngày / Tuần / Tháng). */
export function PlanStepper({
  view,
  anchor,
  today,
  disabled,
  onStep,
  onToday,
  compact = false,
  alwaysToday = false,
}: {
  view: PlanView;
  anchor: Ymd;
  today: Ymd;
  disabled: boolean;
  onStep: (step: -1 | 1) => void;
  onToday: () => void;
  compact?: boolean;
  /** OGS-318 (Mockup V3): nút luôn hiện, chữ "Hôm nay" ở mọi kỳ (đang ở kỳ chứa hôm nay → nút mờ, không bấm được). */
  alwaysToday?: boolean;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const locale = useAppLocale();
  const steps = STEP_LABEL(t)[view];
  const isCurrent = planRange(view, anchor).start === planRange(view, today).start;
  const stepButton = `inline-flex ${compact ? "h-11 w-11" : "h-8 w-8"} items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 ${FOCUS_RING}`;
  return (
    <div className={`flex min-w-0 items-center gap-1.5 ${compact ? "w-full" : ""}`}>
      <button type="button" aria-label={steps.prev} title={steps.prev} disabled={disabled} onClick={() => onStep(-1)} className={stepButton} data-plan-prev>
        <ChevronLeft size={16} aria-hidden />
      </button>
      <button type="button" aria-label={steps.next} title={steps.next} disabled={disabled} onClick={() => onStep(1)} className={stepButton} data-plan-next>
        <ChevronRight size={16} aria-hidden />
      </button>
      <p
        className={`min-w-0 truncate px-1 text-[14px] font-semibold text-slate-800 ${alwaysToday ? "tabular-nums" : ""} ${compact ? "flex-1" : ""}`}
        aria-live="polite"
        title={planRangeTitle(view, anchor, locale)}
        data-plan-title
      >
        {/* V3: tiêu đề số ngắn (mockup "01/12 – 31/12 / 2026"), tên đầy đủ ở tooltip. */}
        {alwaysToday ? planRangeShortTitle(view, anchor) : planRangeTitle(view, anchor, locale)}
      </p>
      {(alwaysToday || !isCurrent) && (
        <button
          type="button"
          onClick={onToday}
          disabled={disabled || (alwaysToday && isCurrent)}
          className={`inline-flex ${compact ? "h-11" : "h-8"} shrink-0 items-center rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-white ${FOCUS_RING}`}
          data-plan-today
        >
          {alwaysToday || view === "day" ? t("homNay") : view === "week" ? t("tuanNay") : t("thangNay")}
        </button>
      )}
    </div>
  );
}

// ---------- Ô lọc trạng thái (OGS-270: 6 ô — + Đã hủy, Đã lưu trữ) ----------

const STATUS_TONE: Record<PlanStatus, { count: string; active: string }> = {
  all: { count: "text-slate-900", active: "border-slate-500 bg-slate-50 ring-2 ring-slate-200" },
  open: { count: "text-blue-700", active: "border-blue-400 bg-blue-50 ring-2 ring-blue-200" },
  done: { count: "text-emerald-700", active: "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200" },
  overdue: { count: "text-red-600", active: "border-red-400 bg-red-50 ring-2 ring-red-200" },
  // OGS-270: 2 ô mới — màu trung tính (không phải việc cần làm).
  cancelled: { count: "text-slate-600", active: "border-slate-400 bg-slate-100 ring-2 ring-slate-200" },
  archived: { count: "text-slate-600", active: "border-slate-400 bg-slate-100 ring-2 ring-slate-200" },
};

export function PlanStatusCells({
  counts,
  value,
  load,
  onChange,
  compact = false,
}: {
  counts: PlanCounts;
  value: PlanStatus;
  load: PlanLoad;
  onChange: (status: PlanStatus) => void;
  compact?: boolean;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const labels = PLAN_STATUS_LABEL(t);
  return (
    <div role="radiogroup" aria-label={t("locTheoTrangThai")} className={`grid gap-1.5 sm:gap-3 ${compact ? "grid-cols-3" : "grid-cols-3 2xl:grid-cols-6"}`} data-plan-status-cells>
      {PLAN_STATUSES.map((status) => {
        const selected = status === value;
        const tone = STATUS_TONE[status];
        const count = counts[status];
        return (
          <button
            key={status}
            type="button"
            role="radio"
            aria-checked={selected}
            data-plan-status={status}
            onClick={() => onChange(status)}
            className={`flex min-w-0 flex-col rounded-xl border text-left transition-colors ${FOCUS_RING} ${compact ? "px-2 py-2" : "px-3 py-3 2xl:px-4"} ${
              selected ? tone.active : "border-slate-200/70 bg-white hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <span className={`break-words font-semibold leading-tight text-slate-500 ${compact ? "text-[11px]" : "text-[11px] uppercase tracking-wide"}`}>{labels[status]}</span>
            <span className={`mt-0.5 font-semibold leading-tight tabular-nums ${compact ? "text-[18px]" : "text-[22px]"} ${count > 0 ? tone.count : "text-slate-900"}`} data-plan-count={status}>
              {load === "loading" ? (
                <>
                  <span className="inline-block h-5 w-7 animate-pulse rounded bg-slate-100 align-middle" aria-hidden />
                  <span className="sr-only">{t("dangTai")}</span>
                </>
              ) : load === "error" ? (
                <span aria-label={t("chuaTaiDuoc")}>—</span>
              ) : (
                count
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- Lọc ưu tiên + Không gian ----------

export const WORKSPACE_LABEL = (t: Translate): Record<string, string> =>
  Object.fromEntries(PLAN_WORKSPACES.map((w) => [w, t(w)]));

const ALL_WORKSPACES = "all";

/**
 * Lựa chọn ô lọc Không gian (OGS-187): Mọi không gian · các Không gian người xem thấy theo thứ tự cột trái, trước các khách có dòng
 * "Clients" (mọi khách). Chưa có danh sách (dữ liệu cũ) → 4 Không gian Khách hàng · Tài chính · Nhân sự · OS (OGS-243).
 */
export function workspaceOptions(
  spaces: readonly MyWorkSpaceRow[] | undefined,
  allLabel: string,
  wsLabel: Record<string, string>,
  label: (row: MyWorkSpaceRow) => string,
): CustomSelectOption[] {
  const all = { value: ALL_WORKSPACES, label: allLabel };
  if (!spaces) return [all, ...PLAN_FILTER_WORKSPACES.map((w) => ({ value: w, label: wsLabel[w] }))];
  const options: CustomSelectOption[] = [all];
  let clientAdded = false;
  for (const row of spaces) {
    if (row.customer && !clientAdded) {
      options.push({ value: CLIENT_KEY, label: wsLabel.client, leading: <SpaceDot color={spaceColor(CLIENT_KEY)} /> });
      clientAdded = true;
    }
    options.push({ value: row.key, label: label(row), depth: row.customer ? 1 : 0, leading: <SpaceDot color={spaceColor(row.key, row.customer)} /> });
  }
  return options;
}

export function PlanFacets({
  filters,
  onChange,
  compact = false,
  spaces,
  extra,
  waitingToggle = false,
}: {
  filters: PlanFilters;
  onChange: (filters: PlanFilters) => void;
  compact?: boolean;
  /** Không gian người xem thấy (OGS-187) — thiếu = 5 Không gian cũ. */
  spaces?: readonly MyWorkSpaceRow[];
  /** Phần thêm cuối hàng (ô Tìm việc — OGS-187). */
  extra?: ReactNode;
  /** OGS-311: nút lọc "Chờ người khác" (Việc của tôi — máy tính + tấm Lọc điện thoại). */
  waitingToggle?: boolean;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const tWs = useTranslations("common.workWorkspace");
  const spaceLabel = useSpaceLabel();
  const wsLabel = WORKSPACE_LABEL(tWs);
  const options = workspaceOptions(spaces, t("moiKhongGian"), wsLabel, spaceLabel);
  return (
    <div className="flex flex-wrap items-center gap-2" data-plan-facets>
      <PriorityToggles filters={filters} onChange={onChange} compact={compact} withLabel />
      {/* Điện thoại: ô Không gian 1 hàng riêng, rộng hết màn — tên khách dài cắt "…" trong nút, không tràn khỏi màn (OGS-187 AC9). */}
      <div className={compact ? "w-full min-w-0" : "w-[220px] min-w-0"} data-plan-workspace>
        <CustomSelect
          value={filters.workspace ?? ALL_WORKSPACES}
          onChange={(v) => onChange({ ...filters, workspace: isPlanWorkspace(v) ? v : null })}
          options={options}
          variant="filter"
          size="sm"
          label={t("khongGian")}
          aria-label={t("khongGian")}
          allValue={ALL_WORKSPACES}
          fullWidth={compact}
        />
      </div>
      {waitingToggle && <WaitingToggle filters={filters} onChange={onChange} compact={compact} />}
      {extra}
    </div>
  );
}

/** Nút lọc ưu tiên P0–P2 (chọn nhiều) — tấm Lọc điện thoại (trong PlanFacets) + khung Lọc máy tính (OGS-315). */
export function PriorityToggles({
  filters,
  onChange,
  compact = false,
  withLabel = false,
}: {
  filters: PlanFilters;
  onChange: (filters: PlanFilters) => void;
  compact?: boolean;
  /** Ghi chữ "Ưu tiên" đầu hàng (khung Lọc máy tính đã có tiêu đề mục → không ghi). */
  withLabel?: boolean;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const priorityLabel = PRIORITY_LABEL(tFormat);
  // OGS-330: không lọc = bật đủ P0 / P1 / P2; bấm 1 nút = tắt / bật mức đó (bật lại đủ / tắt hết → không lọc).
  const togglePriority = (p: PlanPriority) => onChange({ ...filters, priorities: togglePlanPriority(filters.priorities, p) });
  return (
    <div role="group" aria-label={t("uuTien")} className="flex items-center gap-1">
      {withLabel && <span className="mr-0.5 text-[12px] font-medium text-slate-500">{t("uuTien")}</span>}
      {PLAN_PRIORITIES.map((p) => {
        const on = isPlanPriorityOn(filters.priorities, p);
        return (
          <button
            key={p}
            type="button"
            aria-pressed={on}
            data-plan-priority={p}
            title={priorityLabel[PLAN_PRIORITY_VALUE[p]]}
            onClick={() => togglePriority(p)}
            className={`inline-flex ${compact ? "h-10 min-w-11" : "h-8"} items-center gap-1 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
              on ? "border-blue-400 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            <PriorityGlyph priority={PLAN_PRIORITY_VALUE[p]} />
            {p}
          </button>
        );
      })}
    </div>
  );
}

/** OGS-311: nút lọc "Chờ người khác" (bật / tắt) — tấm Lọc điện thoại + khung Lọc máy tính (OGS-315). */
export function WaitingToggle({ filters, onChange, compact = false }: { filters: PlanFilters; onChange: (filters: PlanFilters) => void; compact?: boolean }) {
  const tWaiting = useTranslations("components.workWaiting");
  return (
    <button
      type="button"
      aria-pressed={filters.waiting === true}
      title={tWaiting("locChoNguoiKhacHint")}
      onClick={() => onChange({ ...filters, waiting: !filters.waiting })}
      className={`inline-flex ${compact ? "h-10" : "h-8"} items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
        filters.waiting ? "border-blue-400 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      }`}
      data-plan-waiting
    >
      <Hourglass size={13} aria-hidden />
      {tWaiting("locChoNguoiKhac")}
    </button>
  );
}

// ---------- Tiến độ ----------

export function PlanProgress({ progress, load }: { progress: { done: number; total: number; percent: number }; load: PlanLoad }) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  if (load !== "ready") return null;
  return (
    <div className="flex items-center gap-3" data-plan-progress>
      <span className="shrink-0 text-[12px] font-medium text-slate-500">{t("tienDo")}</span>
      <div
        role="progressbar"
        aria-label={t("tienDo")}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
        className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100"
      >
        <div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${progress.percent}%` }} />
      </div>
      <span className="shrink-0 text-[12px] tabular-nums text-slate-600">
        {t("tienDoValue", { done: progress.done, total: progress.total, percent: progress.percent })}
      </span>
    </div>
  );
}

// ---------- Nhóm thu gọn "Chưa có hạn" ----------

export function NoDeadlineGroup({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white" data-plan-no-deadline>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-4 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS_RING}`}
      >
        <ChevronDown size={15} aria-hidden className={`transition-transform ${open ? "" : "-rotate-90"}`} />
        {t("chuaCoHan")}
        <span className="rounded-full bg-slate-100 px-2 text-[12px] tabular-nums text-slate-600">{count}</span>
      </button>
      {open && <div className="border-t border-slate-100 p-2">{children}</div>}
    </section>
  );
}

// ---------- Dòng việc gọn (Tuần / Tháng) ----------

function PlanChip({ entry, now, onOpen }: { entry: MyWorkEntry; now: Date; onOpen: (entry: MyWorkEntry) => void }) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const overdue = isOverdueEntry(entry, now);
  const closed = isClosedStatus(entry.status);
  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      aria-haspopup="dialog"
      data-plan-item={entry.kind}
      data-task-id={entry.id}
      data-overdue={overdue ? "true" : undefined}
      className={`flex w-full min-w-0 flex-col gap-1 rounded-lg border bg-white px-2 py-1.5 text-left shadow-none transition-colors hover:border-blue-300 ${FOCUS_RING} ${
        overdue ? "border-red-200 border-l-[3px] border-l-red-500" : "border-slate-200"
      }`}
    >
      <span className={`line-clamp-2 break-words text-[12px] font-medium leading-snug ${closed ? "text-slate-500 line-through decoration-slate-300" : "text-slate-800"}`}>
        {entry.title}
      </span>
      <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[entry.status]}`} aria-hidden />
        <PriorityGlyph priority={entry.priority} />
        {entry.deadlineTime && <span className="tabular-nums">{entry.deadlineTime}</span>}
        {overdue && <span className="font-semibold text-red-600">{t("statusOverdue")}</span>}
      </span>
    </button>
  );
}

// ---------- Tuần: 7 cột ----------

export function PlanWeekGrid({
  anchor,
  today,
  now,
  byDay,
  onOpen,
}: {
  anchor: Ymd;
  today: Ymd;
  now: Date;
  byDay: ReadonlyMap<Ymd, MyWorkEntry[]>;
  onOpen: (entry: MyWorkEntry) => void;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const locale = useAppLocale();
  const days = rangeDays(planRange("week", anchor));
  return (
    <div className="overflow-x-auto" data-plan-week>
      <div role="list" aria-label={t("lichTuan")} className="grid min-w-[700px] grid-cols-7 gap-1.5">
        {days.map((day) => {
          const items = byDay.get(day) ?? [];
          const isToday = day === today;
          return (
            <section
              role="listitem"
              key={day}
              data-plan-day={day}
              aria-label={t("ngayCount", { date: `${weekdayShort(dayOfWeek(day), locale)} ${formatDayMonth(day, locale)}`, count: items.length })}
              className={`flex min-h-[220px] min-w-0 flex-col rounded-xl border p-2 ${isToday ? "border-blue-300 bg-blue-50/40" : "border-slate-200 bg-slate-50/60"}`}
            >
              <header className="mb-2 flex items-baseline justify-between gap-1 px-0.5">
                <span className={`text-[12px] font-semibold ${isToday ? "text-blue-700" : "text-slate-700"}`}>
                  {weekdayShort(dayOfWeek(day), locale)} {formatDayMonth(day, locale)}
                </span>
                {items.length > 0 && <span className="text-[11px] tabular-nums text-slate-500">{items.length}</span>}
              </header>
              <div className="flex min-w-0 flex-col gap-1.5">
                {items.map((entry) => (
                  <PlanChip key={entryKey(entry)} entry={entry} now={now} onOpen={onOpen} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Tháng: lưới lịch ----------

export function PlanMonthGrid({
  anchor,
  today,
  now,
  byDay,
  onPickDay,
}: {
  anchor: Ymd;
  today: Ymd;
  now: Date;
  byDay: ReadonlyMap<Ymd, MyWorkEntry[]>;
  onPickDay: (day: Ymd) => void;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const locale = useAppLocale();
  const days = monthGrid(anchor);
  const month = anchor.slice(0, 7);
  return (
    <div className="overflow-x-auto" data-plan-month>
      <div className="min-w-[680px]">
        <div className="grid grid-cols-7 gap-1 pb-1" aria-hidden>
          {days.slice(0, 7).map((day) => (
            <span key={day} className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {weekdayShort(dayOfWeek(day), locale)}
            </span>
          ))}
        </div>
        <div role="grid" aria-label={t("lichThang")} className="grid grid-cols-7 gap-1">
          {days.map((day) => {
            const inMonth = day.slice(0, 7) === month;
            const items = inMonth ? (byDay.get(day) ?? []) : [];
            const { shown, more } = cellPreview(items);
            const isToday = day === today;
            const overdue = items.some((e) => isOverdueEntry(e, now));
            return (
              <button
                key={day}
                type="button"
                role="gridcell"
                data-plan-cell={day}
                disabled={!inMonth}
                onClick={() => onPickDay(day)}
                aria-label={t("xemNgay", { date: formatLongDate(day, locale), count: items.length })}
                className={`flex min-h-[104px] min-w-0 flex-col gap-0.5 rounded-lg border p-1.5 text-left transition-colors ${FOCUS_RING} ${
                  !inMonth
                    ? "cursor-default border-transparent bg-transparent"
                    : isToday
                      ? "border-blue-300 bg-blue-50/50 hover:bg-blue-50"
                      : "border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50"
                }`}
              >
                <span className="flex items-center justify-between gap-1">
                  <span className={`text-[12px] font-semibold tabular-nums ${!inMonth ? "text-slate-300" : isToday ? "text-blue-700" : "text-slate-700"}`}>
                    {Number(day.slice(8, 10))}
                  </span>
                  {items.length > 0 && (
                    <span
                      data-plan-cell-count
                      className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${overdue ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}
                    >
                      {items.length}
                    </span>
                  )}
                </span>
                {shown.map((entry) => (
                  <span
                    key={entryKey(entry)}
                    className={`flex min-w-0 items-center gap-1 text-[11px] leading-4 ${isClosedStatus(entry.status) ? "text-slate-400 line-through" : isOverdueEntry(entry, now) ? "text-red-700" : "text-slate-700"}`}
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[entry.status]}`} aria-hidden />
                    <span className="truncate">{entry.title}</span>
                  </span>
                ))}
                {more > 0 && (
                  <span className="text-[11px] font-semibold text-slate-500" data-plan-more>
                    {t("themN", { count: more })}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------- Điện thoại: danh sách nhóm theo ngày (Tuần / Tháng) ----------

export function PlanDayList({
  byDay,
  today,
  renderEntry,
  onPickDay,
}: {
  byDay: ReadonlyMap<Ymd, MyWorkEntry[]>;
  today: Ymd;
  renderEntry: (entry: MyWorkEntry) => ReactNode;
  onPickDay?: (day: Ymd) => void;
}) {
  const t = useTranslations("components.myTasks.myWorkPlan");
  const locale = useAppLocale();
  const days = [...byDay.keys()].sort();
  return (
    <div className="space-y-4" data-plan-day-list>
      {days.map((day) => {
        const items = byDay.get(day) ?? [];
        const label = `${weekdayShort(dayOfWeek(day), locale)} ${formatDayMonth(day, locale)}`;
        return (
          <section key={day} data-plan-day={day} aria-label={t("ngayCount", { date: label, count: items.length })}>
            <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
              {onPickDay ? (
                <button type="button" onClick={() => onPickDay(day)} className={`inline-flex min-h-11 items-center rounded underline-offset-2 hover:underline ${FOCUS_RING} ${day === today ? "text-blue-700" : ""}`}>
                  {label}
                </button>
              ) : (
                <span className={day === today ? "text-blue-700" : ""}>{label}</span>
              )}
              <span className="rounded-full bg-slate-100 px-2 text-[12px] tabular-nums text-slate-600">{items.length}</span>
            </h3>
            <ul className="space-y-2.5">{items.map(renderEntry)}</ul>
          </section>
        );
      })}
    </div>
  );
}
