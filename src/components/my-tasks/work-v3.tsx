"use client";

import { useId, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, Lightbulb, Plus, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Priority, WorkItemStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { getInitials } from "@/lib/initials";
import { isClosedStatus } from "@/lib/work-item-status";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { MY_WORK_GROUP_BYS, isOverdueEntry, type MyWorkGroupBy, type PlanView } from "@/lib/my-work-plan-model";
import { V3_CARDS, V3_MODES, v3BrandCell, type V3Block, type V3Card, type V3CardFilter, type V3Counts, type V3Mode } from "@/lib/my-work-v3-model";
import { MY_WORK_SORTS, isMyWorkSort, type MyWorkSort } from "@/lib/my-work-order-model";
import { clientColor, ddmm, spaceColor } from "@/lib/my-work-space-model";
import type { WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { CustomSelect } from "@/components/custom-select";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { useAppLocale } from "@/components/i18n/use-format";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { STATUS_LABEL, PRIORITY_LABEL, deadlineHint } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";
import { TaskTick } from "./my-task-tick";
import { useSpaceLabel } from "./my-work-spaces";
import { useSortableRows, type SortableHandleProps, type SortableRowProps } from "@/components/sortable/use-sortable-rows";
import { SortHandle, SortIndicator } from "@/components/sortable/sort-handle";

// OGS-318 — các khối của trang Công việc V3 (máy tính): 2 tab Công việc · Hộp xử lý (+ nút Việc mới) · 4 thẻ số bấm để lọc · hàng công cụ
// (ô tìm, Nhóm theo, nút Bộ lọc, Danh sách / Lịch) · tiến độ kỳ · bảng 1 dòng / việc đúng 7 cột (thêm cột PIC khi nhóm khác PIC) · thẻ
// "Nguyên tắc mới" của cột trái. Dòng việc KHÔNG gắn nhãn nào (Mình tạo, FIN, Agent AI, Riêng tư, Quá hạn, Đang chờ…) — xem trong chi tiết
// việc. Luật dữ liệu: src/lib/my-work-v3-model.ts.
// OGS-345: ô Brand = "Nhãn · Khách" (khối mang tên khách: chỉ Nhãn) · khối Khách hàng: việc con lẻ có chữ nhỏ "thuộc <việc cha>" cạnh tên.
// OGS-349: nút chế độ có thêm Kanban (bảng 5 cột: work-v3-kanban.tsx).
// OGS-351 (mockup My Task Studio — điện thoại ≤ 900px dùng chung các khối này): tab "▤ Công việc" · "▣ Hộp xử lý" + bộ đếm, nút "＋ Việc
// mới" xếp dọc dưới tab; ô tìm chiếm cả hàng; bảng cuộn ngang trong khung (rộng tối thiểu 760px), ô tick + cột Tên việc đứng yên khi cuộn,
// ô tick to 44px; ≤ 420px chữ tab 13px, thẻ số padding 10px. Hộp xử lý: tiêu đề + dòng phụ, nhóm nút lọc kiểu segmented (.seg).
// OGS-334: ô "Sắp xếp: Theo hạn / Tự xếp" (SortSelect). Tự xếp → bảng thêm cột tay nắm đầu dòng (đứng yên khi cuộn ngang); mỗi khối là 1 nhóm
// kéo riêng (khối kéo dùng chung: src/components/sortable). Kéo không đổi PIC / Ngày làm / trạng thái — màn cha lưu thứ tự.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40";

export type WorkPageSection = "tasks" | "inbox";

// ---------- Tab + nút Việc mới ----------

export function WorkPageTabs({
  value,
  onChange,
  inboxCount,
  onCreate,
}: {
  value: WorkPageSection;
  onChange: (value: WorkPageSection) => void;
  /** null = đang tải. */
  inboxCount: number | null;
  onCreate: () => void;
}) {
  const t = useTranslations("components.myTasks.workV3");
  const tabs: WorkPageSection[] = ["tasks", "inbox"];
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = value === "tasks" ? "inbox" : "tasks";
    onChange(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-work-tab="${next}"]`)?.focus());
  };
  return (
    <div className="flex min-w-0 items-end justify-between gap-3 max-[900px]:flex-col max-[900px]:items-stretch" data-work-tabs-row>
      <div role="tablist" aria-label={t("tabsAria")} onKeyDown={onKeyDown} className={cn(OS_TAB_BAR_CLASS, "inline-flex max-[900px]:flex")}>
        {tabs.map((tab) => {
          const active = tab === value;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              data-work-tab={tab}
              onClick={() => !active && onChange(tab)}
              className={cn(osTabClass(active), "min-h-10 max-[900px]:min-h-11 max-[900px]:flex-1 max-[900px]:justify-center max-[900px]:px-2.5 max-[420px]:text-[13px]")}
            >
              <span aria-hidden className="text-slate-400">
                {tab === "tasks" ? "▤" : "▣"}
              </span>
              {tab === "tasks" ? t("tabCongViec") : t("tabHopXuLy")}
              {tab === "inbox" && (
                <span
                  className={cn(
                    "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                    inboxCount ? "bg-os-primary text-white" : "bg-slate-100 text-slate-500",
                  )}
                  data-work-inbox-count
                >
                  {inboxCount ?? "…"}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onCreate}
        aria-haspopup="dialog"
        className={cn(
          "mb-1 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-os-primary px-3.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-os-primary-hover max-[900px]:mb-0 max-[900px]:h-11 max-[900px]:justify-center",
          FOCUS_RING,
        )}
        data-work-create
      >
        <Plus size={15} aria-hidden />
        {t("viecMoi")}
      </button>
    </div>
  );
}

// ---------- 4 thẻ số ----------

const CARD_TONE: Record<V3Card, string> = {
  open: "text-slate-900",
  overdue: "text-red-600",
  waiting: "text-amber-600",
  done: "text-emerald-600",
};

export function WorkCards({
  counts,
  value,
  load,
  onChange,
}: {
  counts: V3Counts;
  value: V3CardFilter;
  load: "ready" | "loading" | "error";
  onChange: (value: V3CardFilter) => void;
}) {
  const t = useTranslations("components.myTasks.workV3");
  return (
    <div role="group" aria-label={t("cardsAria")} className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-work-cards>
      {V3_CARDS.map((card) => {
        const active = card === value;
        return (
          <button
            key={card}
            type="button"
            aria-pressed={active}
            title={active ? t("boLocThe") : undefined}
            onClick={() => onChange(active ? "all" : card)}
            data-work-card={card}
            className={cn(
              "flex min-w-0 flex-col rounded-xl border bg-white px-4 py-3 text-left transition-colors max-[420px]:p-2.5",
              FOCUS_RING,
              active ? "border-os-primary ring-2 ring-os-primary/20" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50",
            )}
          >
            <span className="text-[12px] font-semibold text-slate-600">{t(`card.${card}`)}</span>
            <span className={cn("mt-0.5 text-[24px] font-semibold leading-tight tabular-nums", CARD_TONE[card])} data-work-card-count={card}>
              {load === "loading" ? (
                <>
                  <span className="inline-block h-6 w-8 animate-pulse rounded bg-slate-100 align-middle" aria-hidden />
                  <span className="sr-only">{t("dangTai")}</span>
                </>
              ) : load === "error" ? (
                <span aria-label={t("chuaTaiDuoc")}>—</span>
              ) : (
                counts[card]
              )}
            </span>
            <span className="mt-0.5 truncate text-[12px] text-slate-500">{t(`cardHint.${card}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- Hàng công cụ ----------

export function WorkSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useTranslations("components.myTasks.workV3");
  return (
    <div className="relative w-[280px] min-w-0 max-w-full max-[900px]:w-full" data-work-search>
      <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("timViec")}
        aria-label={t("timViecAria")}
        maxLength={100}
        className={cn(
          "h-9 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-8 pr-9 text-[13px] text-slate-800 max-[900px]:h-11 max-[900px]:text-[16px] placeholder:text-slate-400 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none",
          FOCUS_RING,
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t("xoaTuKhoa")}
          title={t("xoaTuKhoa")}
          className={cn("absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-slate-700", FOCUS_RING)}
        >
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

/**
 * Ô chọn "Nhóm theo". OGS-316: có `workload` (phạm vi Team / Toàn công ty) → thêm mục "Workload" cuối danh sách; đang bật thì ô hiện
 * "Nhóm theo Workload", chọn 1 kiểu nhóm thì màn cha tắt Workload.
 */
export function GroupBySelect({
  value,
  onChange,
  workload,
  fullWidth = false,
}: {
  value: MyWorkGroupBy;
  onChange: (value: MyWorkGroupBy) => void;
  workload?: { active: boolean; onSelect: () => void } | null;
  /** OGS-351: khối Bộ lọc điện thoại — giãn hết ô. */
  fullWidth?: boolean;
}) {
  const t = useTranslations("components.myTasks.workV3");
  const tBlocks = useTranslations("components.myTasks.myWorkBlocks");
  const keys: readonly (MyWorkGroupBy | "workload")[] = workload ? [...MY_WORK_GROUP_BYS, "workload"] : MY_WORK_GROUP_BYS;
  const current: MyWorkGroupBy | "workload" = workload?.active ? "workload" : value;
  const options = keys.map((g) => ({ value: g, label: tBlocks(`kieu.${g}`) }));
  return (
    <div className={cn("min-w-0", fullWidth ? "w-full" : "w-[190px]")} data-work-group-by={current}>
      <CustomSelect
        value={current}
        onChange={(v) => {
          if (v === current) return;
          if (v === "workload") {
            workload?.onSelect();
            return;
          }
          const next = MY_WORK_GROUP_BYS.find((g) => g === v);
          if (next) onChange(next);
        }}
        options={options}
        size="sm"
        aria-label={tBlocks("nhomTheo")}
        triggerContent={
          <>
            <span className="min-w-0 flex-1 truncate text-left">{t("nhomTheoValue", { name: tBlocks(`kieu.${current}`) })}</span>
            <ChevronDown size={14} aria-hidden className="shrink-0 text-slate-400" />
          </>
        }
        triggerClassName="flex h-8 w-full items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-slate-700 max-[900px]:h-11 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40"
      />
    </div>
  );
}

/** OGS-334: ô chọn "Sắp xếp: Theo hạn / Tự xếp" (lựa chọn lưu theo từng người — màn cha lưu). */
export function SortSelect({ value, onChange, fullWidth = false }: { value: MyWorkSort; onChange: (value: MyWorkSort) => void; fullWidth?: boolean }) {
  const t = useTranslations("components.myTasks.workV3");
  const options = MY_WORK_SORTS.map((s) => ({ value: s, label: t(`sort.${s}`) }));
  return (
    <div className={cn("min-w-0", fullWidth ? "w-full" : "w-[170px]")} data-work-sort={value}>
      <CustomSelect
        value={value}
        onChange={(v) => {
          if (v !== value && isMyWorkSort(v)) onChange(v);
        }}
        options={options}
        size="sm"
        aria-label={t("sapXep")}
        triggerContent={
          <>
            <span className="min-w-0 flex-1 truncate text-left">{t("sapXepValue", { name: t(`sort.${value}`) })}</span>
            <ChevronDown size={14} aria-hidden className="shrink-0 text-slate-400" />
          </>
        }
        triggerClassName="flex h-8 w-full items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-slate-700 max-[900px]:h-11 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40"
      />
    </div>
  );
}

export function WorkModeSwitch({ value, onChange }: { value: V3Mode; onChange: (value: V3Mode) => void }) {
  const t = useTranslations("components.myTasks.workV3");
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = V3_MODES.indexOf(value);
    const next = V3_MODES[(i + (e.key === "ArrowRight" ? 1 : -1) + V3_MODES.length) % V3_MODES.length];
    onChange(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-work-mode="${next}"]`)?.focus());
  };
  return (
    <div
      role="radiogroup"
      aria-label={t("cheDoXem")}
      onKeyDown={onKeyDown}
      className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-100 p-0.5 max-[900px]:flex max-[900px]:w-full"
    >
      {V3_MODES.map((mode) => {
        const selected = mode === value;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-work-mode={mode}
            onClick={() => !selected && onChange(mode)}
            className={cn(
              "inline-flex h-8 items-center justify-center rounded-md px-3 text-[13px] font-semibold transition-colors max-[900px]:h-10 max-[900px]:flex-1",
              FOCUS_RING,
              selected ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {t(`mode.${mode}`)}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Tiến độ ----------

export function WorkProgress({ view, progress, load }: { view: PlanView; progress: { done: number; total: number; percent: number }; load: "ready" | "loading" | "error" }) {
  const t = useTranslations("components.myTasks.workV3");
  if (load !== "ready") return null;
  const label = t(`tienDo.${view}`);
  return (
    <div className="flex items-center gap-3" data-work-progress>
      <span className="shrink-0 text-[12px] font-semibold text-slate-600">{label}</span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
        className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100"
      >
        <div className="h-full rounded-full bg-os-primary transition-[width]" style={{ width: `${progress.percent}%` }} />
      </div>
      <span className="shrink-0 text-[12px] tabular-nums text-slate-600">{t("tienDoValue", { done: progress.done, total: progress.total, percent: progress.percent })}</span>
    </div>
  );
}

// ---------- Thẻ "Nguyên tắc mới" (cột trái) ----------

export function PrincipleCard() {
  const t = useTranslations("components.myTasks.workV3");
  return (
    <aside className="rounded-xl border border-dashed border-slate-300 bg-white px-3.5 py-3" data-work-principle>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-os-primary">
        <Lightbulb size={14} aria-hidden />
        {t("nguyenTacTieuDe")}
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{t("nguyenTacNoiDung")}</p>
    </aside>
  );
}

// ---------- Bảng 1 dòng / việc ----------

/** 7 cột cố định: ô tick · Tên việc · Brand · Status · Ưu tiên · Deadline · Mã task. Có PIC: thêm cột PIC sau Brand (Mã task vẫn cuối). */
const GRID_7 = "grid grid-cols-[28px_minmax(160px,1fr)_110px_104px_56px_84px_88px] items-center gap-x-2";
const GRID_8 = "grid grid-cols-[28px_minmax(160px,1fr)_110px_120px_104px_56px_84px_88px] items-center gap-x-2";
/**
 * Bề rộng tối thiểu = tổng cột + khoảng cách + lề (px-3) — hẹp hơn thì cuộn ngang (không mất cột).
 * 7 cột: 630 + 6×8 + 24 = 702px → vừa khung nội dung ở màn 1280px (≈728px). OGS-351: điện thoại (≤ 900px) tối thiểu 760px (mockup).
 */
const TABLE_MIN = { 7: "min-w-[702px] max-[900px]:min-w-[760px]", 8: "min-w-[830px]" } as const;

/**
 * OGS-351: ô tick + cột Tên việc đứng yên khi cuộn ngang. Ô tick phủ cả lề trái của dòng (-ml-3 pl-3 → 0–40px), ô Tên việc phủ khoảng cách
 * cột (-ml-2 pl-2 → từ 40px). Nền theo dòng (bg-inherit: trắng / hover / đang mở) để chữ cột khác trượt bên dưới không lộ ra.
 */
const STICKY_TICK = "sticky left-0 z-[1] -ml-3 self-stretch bg-inherit pl-3";
const STICKY_NAME = "sticky left-10 z-[1] -ml-2 self-stretch bg-inherit pl-2 shadow-[1px_0_0_0_var(--color-slate-100)]";

/**
 * OGS-334 — Tự xếp: thêm cột tay nắm đầu dòng (máy tính 24px; điện thoại 32px → vùng chạm 44 × 44px cùng lề trái). Ô tay nắm phủ lề trái
 * (-ml-3 pl-3), ô tick + Tên việc dời sang phải đúng bằng cột thêm (+ khoảng cách 8px) và vẫn đứng yên khi cuộn ngang.
 */
const SORT_LAYOUT = {
  desk: {
    7: { grid: "grid grid-cols-[24px_28px_minmax(160px,1fr)_110px_104px_56px_84px_88px] items-center gap-x-2", min: "min-w-[734px]" },
    8: { grid: "grid grid-cols-[24px_28px_minmax(160px,1fr)_110px_120px_104px_56px_84px_88px] items-center gap-x-2", min: "min-w-[862px]" },
    tick: "sticky left-9 z-[1] -ml-2 self-stretch bg-inherit pl-2",
    name: "sticky left-[72px] z-[1] -ml-2 self-stretch bg-inherit pl-2 shadow-[1px_0_0_0_var(--color-slate-100)]",
  },
  touch: {
    7: { grid: "grid grid-cols-[32px_28px_minmax(160px,1fr)_110px_104px_56px_84px_88px] items-center gap-x-2", min: "min-w-[800px]" },
    8: { grid: "grid grid-cols-[32px_28px_minmax(160px,1fr)_110px_120px_104px_56px_84px_88px] items-center gap-x-2", min: "min-w-[870px]" },
    tick: "sticky left-11 z-[1] -ml-2 self-stretch bg-inherit pl-2",
    name: "sticky left-20 z-[1] -ml-2 self-stretch bg-inherit pl-2 shadow-[1px_0_0_0_var(--color-slate-100)]",
  },
} as const;
const STICKY_HANDLE = "sticky left-0 z-[1] -ml-3 self-stretch bg-inherit pl-3";

/** Bố cục bảng: lưới cột · bề rộng tối thiểu · lớp đứng yên của ô tick / Tên việc (có / không cột tay nắm). */
interface TableLayout {
  grid: string;
  min: string;
  tick: string;
  name: string;
  /** Có cột tay nắm (Tự xếp). */
  sortable: boolean;
}

function tableLayout(withPic: boolean, sortable: boolean, touch: boolean): TableLayout {
  if (!sortable) return { grid: withPic ? GRID_8 : GRID_7, min: withPic ? TABLE_MIN[8] : TABLE_MIN[7], tick: STICKY_TICK, name: STICKY_NAME, sortable };
  const l = touch ? SORT_LAYOUT.touch : SORT_LAYOUT.desk;
  const cols = withPic ? l[8] : l[7];
  return { grid: cols.grid, min: cols.min, tick: l.tick, name: l.name, sortable };
}

const STATUS_TONE: Record<WorkItemStatus, string> = {
  TODO: "bg-slate-100 text-slate-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  BLOCKED: "bg-amber-50 text-amber-800",
  IN_REVIEW: "bg-violet-50 text-violet-700",
  DONE: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-50 text-slate-500",
};

const PRIORITY_META: Record<Priority, { code: string; dot: string }> = {
  CRITICAL: { code: "P0", dot: "bg-red-500" },
  HIGH: { code: "P1", dot: "bg-amber-400" },
  MEDIUM: { code: "P2", dot: "bg-slate-400" },
  LOW: { code: "P3", dot: "bg-slate-200" },
};

const NEUTRAL = "#94A3B8";

/** Tên + biểu tượng đầu khối (PIC: avatar chữ tắt; khác: chấm màu). */
function useBlockHead(): (block: V3Block<MyWorkEntry>) => { name: string; avatar: string | null; color: string } {
  const t = useTranslations("components.myTasks.workV3");
  const tBlocks = useTranslations("components.myTasks.myWorkBlocks");
  const spaceLabel = useSpaceLabel();
  return (block) => {
    switch (block.kind) {
      case "person":
        return { name: block.viewer ? tBlocks("tenBan", { name: block.name ?? "" }) : (block.name ?? ""), avatar: getInitials(block.name), color: NEUTRAL };
      case "unassigned":
        return { name: tBlocks("chuaGiao"), avatar: "?", color: NEUTRAL };
      case "customer":
        return { name: block.name ?? "", avatar: null, color: block.customer ? clientColor(block.customer) : NEUTRAL };
      case "noCustomer":
        return { name: tBlocks("chuaGanKhach"), avatar: null, color: NEUTRAL };
      case "brand":
      case "project":
        return { name: block.name ?? "", avatar: null, color: NEUTRAL };
      case "noBrand":
        return { name: t("chuaGanNhan"), avatar: null, color: NEUTRAL };
      case "noProject":
        return { name: t("khongThuocDuAn"), avatar: null, color: NEUTRAL };
      case "space": {
        const key = block.space?.key ?? "ai_os";
        const workspace = (block.space?.workspace ?? "ai_os") as WorkWorkspaceValue;
        return { name: spaceLabel({ key, workspace, customer: null }), avatar: null, color: spaceColor(key) };
      }
      case "noDate":
        return { name: t("chuaCoNgay"), avatar: getInitials(t("chuaCoNgay")), color: NEUTRAL };
      case "all":
        return { name: t("tatCaViec"), avatar: null, color: NEUTRAL };
      case "area":
        // OGS-307: khối FIN / Client / People / OS chỉ dùng ở điện thoại — bảng V3 nhóm theo Không gian bằng kind "space".
        return { name: tBlocks(`khoi.${block.area ?? "os"}`), avatar: null, color: NEUTRAL };
    }
  };
}

function HeaderRow({ withPic, layout }: { withPic: boolean; layout: TableLayout }) {
  const t = useTranslations("components.myTasks.workV3");
  return (
    <div role="row" className={cn(layout.grid, "h-9 border-b border-slate-200 bg-slate-50 px-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500")}>
      {/* Ô tiêu đề phải nằm trong lưới (không sr-only chính ô) — chỉ ẩn chữ, nếu không các tiêu đề sau dồn lệch 1 cột. */}
      {layout.sortable && (
        <span role="columnheader" className={cn(STICKY_HANDLE, "flex items-center")}>
          <span className="sr-only">{t("col.keo")}</span>
        </span>
      )}
      <span role="columnheader" className={cn(layout.tick, "flex items-center")}>
        <span className="sr-only">{t("col.tick")}</span>
      </span>
      <span role="columnheader" className={cn(layout.name, "flex items-center")}>
        {t("col.ten")}
      </span>
      <span role="columnheader">{t("col.brand")}</span>
      {withPic && <span role="columnheader">{t("col.pic")}</span>}
      <span role="columnheader">{t("col.status")}</span>
      <span role="columnheader">{t("col.uuTien")}</span>
      <span role="columnheader">{t("col.deadline")}</span>
      <span role="columnheader" className="text-right">
        {t("col.ma")}
      </span>
    </div>
  );
}

function TaskRow({
  entry,
  withPic,
  hideCustomer,
  parentNote,
  layout,
  today,
  now,
  active,
  onOpen,
  complete,
  touch,
  sort,
}: {
  entry: MyWorkEntry;
  withPic: boolean;
  /** Khối đã mang tên khách → ô Brand không lặp tên khách. */
  hideCustomer: boolean;
  /** Khối Khách hàng: việc con hiện "thuộc <việc cha>". */
  parentNote: boolean;
  layout: TableLayout;
  today: Ymd;
  now: Date;
  active: boolean;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** OGS-351: điện thoại — ô tick to (vùng chạm 44px). */
  touch: boolean;
  /** OGS-334: Tự xếp — tay nắm + thuộc tính dòng của khối kéo. */
  sort?: { row: SortableRowProps; handle: SortableHandleProps; lifted: boolean } | null;
}) {
  const t = useTranslations("components.myTasks.workV3");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const closed = isClosedStatus(entry.status);
  const overdue = isOverdueEntry(entry, now);
  const brandCell = v3BrandCell(entry, hideCustomer);
  const parentTitle = parentNote && entry.kind === "subtask" ? entry.parent.title : null;
  const priority = PRIORITY_META[entry.priority];
  const dash = <span className="text-slate-300">—</span>;
  const open = () => onOpen(entry);
  return (
    <div
      role="row"
      data-work-row={entry.kind}
      data-task-id={entry.id}
      {...sort?.row}
      data-work-row-lifted={sort?.lifted ? "" : undefined}
      className={cn(
        layout.grid,
        "h-11 border-b border-slate-100 px-3 text-[13px] last:border-b-0",
        sort?.lifted ? "rounded-md bg-white shadow-lg ring-1 ring-os-primary/30" : "transition-colors",
        !sort?.lifted && (active ? "bg-os-soft" : "bg-white hover:bg-slate-50"),
      )}
    >
      {layout.sortable && sort && (
        <span role="cell" className={cn(STICKY_HANDLE, "flex items-center")}>
          <SortHandle handle={sort.handle} label={t("keoDoiThuTu", { title: entry.title })} hint={t("keoGoiY")} className="-ml-3 w-[calc(100%+0.75rem)]" />
        </span>
      )}
      <span role="cell" className={cn(layout.tick, "flex items-center")}>
        <TaskTick entry={entry} handlers={complete?.(entry)} size={touch ? "lg" : "md"} />
      </span>
      <span role="cell" className={cn(layout.name, "flex min-w-0 items-center gap-1.5")}>
        <button
          type="button"
          onClick={open}
          aria-haspopup="dialog"
          title={entry.title}
          className={cn("block min-w-0 max-w-full truncate rounded text-left font-medium", FOCUS_RING, closed ? "text-slate-400 line-through decoration-slate-300" : "text-slate-800 hover:text-os-primary")}
          data-work-row-title
        >
          {entry.title}
        </button>
        {parentTitle && (
          <span className="min-w-0 max-w-[50%] shrink-0 truncate text-[11px] text-slate-400" title={t("thuocViecCha", { title: parentTitle })} data-work-row-parent>
            {t("thuocViecCha", { title: parentTitle })}
          </span>
        )}
      </span>
      <span role="cell" className="min-w-0 truncate text-slate-700" title={brandCell.label ?? undefined} data-work-row-brand>
        {brandCell.label ? (
          <>
            {brandCell.brand}
            {brandCell.brand && brandCell.customer && <span className="text-slate-400"> · </span>}
            {brandCell.customer && (
              <span className="text-slate-500" data-work-row-customer>
                {brandCell.customer}
              </span>
            )}
          </>
        ) : (
          dash
        )}
      </span>
      {withPic && (
        <span role="cell" className="min-w-0 truncate text-slate-700" title={entry.assignee?.name} data-work-row-pic>
          {entry.assignee?.name ?? <span className="text-slate-400">{t("chuaGiao")}</span>}
        </span>
      )}
      <span role="cell" className="min-w-0">
        <span className={cn("inline-flex h-6 max-w-full items-center truncate rounded-md px-2 text-[12px] font-medium", STATUS_TONE[entry.status])} data-work-row-status={entry.status}>
          {STATUS_LABEL(tFormat)[entry.status]}
        </span>
      </span>
      <span role="cell" className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-700" title={PRIORITY_LABEL(tFormat)[entry.priority]} data-work-row-priority={priority.code}>
        <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", priority.dot)} />
        {priority.code}
      </span>
      <span
        role="cell"
        className={cn("whitespace-nowrap text-[12px] tabular-nums", overdue ? "font-semibold text-red-600" : "text-slate-600")}
        title={entry.deadline ? deadlineHint(tFormat, entry, today, locale) : undefined}
        data-work-row-deadline={overdue ? "overdue" : undefined}
      >
        {entry.deadline ? (
          <>
            {[ddmm(entry.deadline), entry.deadlineTime].filter(Boolean).join(" ")}
            {overdue && (
              <span className="ml-1" aria-label={t("quaHan")}>
                !
              </span>
            )}
          </>
        ) : (
          dash
        )}
      </span>
      <span role="cell" className="min-w-0 text-right">
        {entry.key ? (
          <button
            type="button"
            onClick={open}
            aria-label={t("moViec", { code: entry.key })}
            className={cn("max-w-full truncate rounded font-mono text-[12px] font-semibold text-slate-500 hover:text-os-primary hover:underline", FOCUS_RING)}
            data-work-row-code
          >
            {entry.key}
          </button>
        ) : (
          dash
        )}
      </span>
    </div>
  );
}

/** OGS-334: Tự xếp — màn cha nhận thứ tự mới của 1 khối (khoá dòng = entryKey) và tự lưu / trả về khi lỗi. */
export interface WorkTableSort {
  onReorder: (blockKey: string, nextKeys: string[], movedKey: string) => void;
}

type RowRender = (entry: MyWorkEntry, sort: { row: SortableRowProps; handle: SortableHandleProps; lifted: boolean } | null) => ReactNode;

/** Thân 1 khối = 1 nhóm kéo (OGS-334): chỉ kéo trong khối này; ra ngoài khối thì thả không được, dòng về chỗ cũ. */
function BlockRows({ block, id, sort, renderRow }: { block: V3Block<MyWorkEntry>; id?: string; sort: WorkTableSort | null; renderRow: RowRender }) {
  const t = useTranslations("components.myTasks.workV3");
  const keys = block.rows.map(entryKey);
  const sortable = useSortableRows({
    ids: keys,
    disabled: !sort,
    onReorder: (next, moved) => sort?.onReorder(block.key, next, moved),
    movedMessage: (position, total) => t("daChuyenViTri", { position, total }),
  });
  if (!sort) return <div id={id}>{block.rows.map((entry) => renderRow(entry, null))}</div>;
  return (
    <div id={id} ref={sortable.containerRef} className="relative">
      {block.rows.map((entry) => {
        const key = entryKey(entry);
        return renderRow(entry, { row: sortable.rowProps(key), handle: sortable.handleProps(key), lifted: sortable.liftedId === key });
      })}
      <SortIndicator top={sortable.indicator} />
      <span className="sr-only" aria-live="polite">
        {sortable.liveMessage}
      </span>
    </div>
  );
}

/**
 * Bảng việc: 1 hàng tiêu đề cột + các khối (đầu khối: mũi tên thu gọn · avatar / chấm · tên · "N việc hiển thị · M xong"). Khối "all"
 * (Không nhóm) không có đầu khối. Rộng hẹp → cuộn ngang, không mất cột.
 */
export function WorkTable({
  blocks,
  withPic,
  collapsed,
  onToggle,
  today,
  now,
  activeKey,
  onOpen,
  complete,
  touch = false,
  sort = null,
}: {
  blocks: readonly V3Block<MyWorkEntry>[];
  withPic: boolean;
  collapsed: ReadonlySet<string>;
  onToggle: (key: string) => void;
  today: Ymd;
  now: Date;
  activeKey: string | null;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** OGS-351: điện thoại — ô tick to (vùng chạm 44px). */
  touch?: boolean;
  /** OGS-334: Tự xếp — có cột tay nắm, kéo đổi thứ tự trong từng khối. null = Theo hạn (không tay nắm). */
  sort?: WorkTableSort | null;
}) {
  const t = useTranslations("components.myTasks.workV3");
  const tBlocks = useTranslations("components.myTasks.myWorkBlocks");
  const headOf = useBlockHead();
  const idPrefix = useId();
  const layout = tableLayout(withPic, sort !== null, touch);
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" data-work-table data-work-table-sort={sort ? "manual" : "due"}>
      <div role="table" aria-label={t("bangViec")} className={layout.min}>
        <div role="rowgroup">
          <HeaderRow withPic={withPic} layout={layout} />
        </div>
        {blocks.map((block) => {
          const renderRow: RowRender = (entry, rowSort) => (
            <TaskRow
              key={entryKey(entry)}
              entry={entry}
              withPic={withPic}
              hideCustomer={block.hideCustomer}
              parentNote={block.parentNote}
              layout={layout}
              today={today}
              now={now}
              active={activeKey === entryKey(entry)}
              onOpen={onOpen}
              complete={complete}
              touch={touch}
              sort={rowSort}
            />
          );
          if (block.kind === "all") {
            return (
              <div role="rowgroup" key={block.key} data-work-block="all">
                <BlockRows block={block} sort={sort} renderRow={renderRow} />
              </div>
            );
          }
          const head = headOf(block);
          const open = !collapsed.has(block.key);
          const bodyId = `${idPrefix}-${block.key.replace(/[^A-Za-z0-9_-]/g, "-")}`;
          return (
            <div role="rowgroup" key={block.key} aria-label={head.name} data-work-block={block.key} data-work-block-kind={block.kind}>
              <div role="row" className="border-b border-slate-200 bg-slate-50/70">
                <span role="cell" className="block">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={bodyId}
                    onClick={() => onToggle(block.key)}
                    title={open ? tBlocks("thuGon", { name: head.name }) : tBlocks("moRong", { name: head.name })}
                    // OGS-351: điện thoại — đầu khối đứng yên khi cuộn ngang (rộng bằng khung nhìn, không theo bảng 760px).
                    className={cn(
                      "flex h-11 w-full min-w-0 items-center gap-2 px-3 text-left hover:bg-slate-100 max-[900px]:sticky max-[900px]:left-0 max-[900px]:w-[calc(100vw-2.5rem)]",
                      FOCUS_RING,
                    )}
                    data-work-block-toggle
                  >
                    <ChevronDown size={15} aria-hidden className={cn("shrink-0 text-slate-500 transition-transform", open ? "" : "-rotate-90")} />
                    {head.avatar ? (
                      <span aria-hidden className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-os-soft text-[10px] font-bold text-os-primary">
                        {head.avatar}
                      </span>
                    ) : (
                      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: head.color }} />
                    )}
                    <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800">{head.name}</span>
                    <span className="ml-auto shrink-0 text-[12px] tabular-nums text-slate-500" data-work-block-count>
                      {t("soViecKhoi", { shown: block.rows.length, done: block.done })}
                    </span>
                  </button>
                </span>
              </div>
              {open && <BlockRows block={block} id={bodyId} sort={sort} renderRow={renderRow} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Hộp xử lý: bộ lọc ----------

export type InboxFilter = "all" | "approvals" | "ai";
const INBOX_FILTERS: readonly InboxFilter[] = ["all", "approvals", "ai"];

/** OGS-351: đầu Hộp xử lý (mockup) — tiêu đề + dòng phụ. */
export function InboxHeader() {
  const t = useTranslations("components.myTasks.workV3");
  return (
    <div data-inbox-header>
      <h2 className="text-[18px] font-semibold text-slate-900">{t("inbox.tieuDe")}</h2>
      <p className="mt-0.5 text-[13px] text-slate-500">{t("inbox.moTa")}</p>
    </div>
  );
}

/** Nhóm nút lọc Hộp xử lý (mockup `.seg`): Tất cả · Chờ duyệt · AI cần xử lý, mỗi nút có số. Điện thoại: giãn hết hàng, nút cao 44px. */
export function InboxFilterChips({ value, onChange, counts }: { value: InboxFilter; onChange: (value: InboxFilter) => void; counts: Record<InboxFilter, number | null> }) {
  const t = useTranslations("components.myTasks.workV3");
  // ←/→ (↑/↓) đổi lựa chọn, chỉ ô đang chọn nhận Tab — đúng mẫu radiogroup như nút Danh sách / Lịch.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const i = INBOX_FILTERS.indexOf(value);
    const next = INBOX_FILTERS[(i + dir + INBOX_FILTERS.length) % INBOX_FILTERS.length];
    onChange(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-inbox-filter-option="${next}"]`)?.focus());
  };
  return (
    <div
      role="radiogroup"
      aria-label={t("inbox.locAria")}
      onKeyDown={onKeyDown}
      className="inline-flex max-w-full rounded-lg border border-slate-200 bg-slate-100 p-0.5 max-[900px]:flex max-[900px]:w-full"
      data-inbox-filter={value}
    >
      {INBOX_FILTERS.map((f) => {
        const selected = f === value;
        return (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => !selected && onChange(f)}
            data-inbox-filter-option={f}
            className={cn(
              "inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition-colors max-[900px]:h-11 max-[900px]:flex-1 max-[900px]:px-1.5",
              FOCUS_RING,
              selected ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            <span className="min-w-0 truncate">{t(`inbox.${f}`)}</span>
            <span className="shrink-0 tabular-nums text-[12px] opacity-80">{counts[f] ?? "…"}</span>
          </button>
        );
      })}
    </div>
  );
}

export function InboxSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}
