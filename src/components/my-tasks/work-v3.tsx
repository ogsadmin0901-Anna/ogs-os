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
import { useAppLocale } from "@/components/i18n/use-format";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import type { Translate } from "@/i18n/translate";
import { STATUS_LABEL, PRIORITY_LABEL, deadlineHint } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";
import { TaskTick } from "./my-task-tick";
import { useSpaceLabel } from "./my-work-spaces";
import { MT_BUTTON_PRIMARY, MT_FOCUS, MT_GAVATAR, MT_SEG, mtSegButton } from "./work-v3-style";
import { useSortableRows, type SortableHandleProps, type SortableRowProps } from "@/components/sortable/use-sortable-rows";
import { WORK_TABLE_DEFAULT_COLUMNS, WORK_TABLE_STICKY_HANDLE, workRowStatus, workTableLayout, type WorkTableColumns, type WorkTableLayout } from "./work-table-model";
import { SortHandle, SortIndicator } from "@/components/sortable/sort-handle";

// OGS-318 — các khối của trang Công việc V3 (máy tính): 2 tab Công việc · Hộp xử lý (+ nút Việc mới) · 4 thẻ số bấm để lọc · hàng công cụ
// (ô tìm, Nhóm theo, nút Bộ lọc, Danh sách / Lịch) · tiến độ kỳ · bảng 1 dòng / việc đúng 7 cột (OGS-364: mọi phạm vi, mọi kiểu nhóm) · thẻ
// "Nguyên tắc mới" của cột trái. Dòng việc KHÔNG gắn nhãn nào (Mình tạo, FIN, Agent AI, Riêng tư, Quá hạn, Đang chờ…) — xem trong chi tiết
// việc. Luật dữ liệu: src/lib/my-work-v3-model.ts.
// OGS-345: ô Brand = "Nhãn · Khách" (khối mang tên khách: chỉ Nhãn) · khối Khách hàng: việc con lẻ có chữ nhỏ "thuộc <việc cha>" cạnh tên.
// OGS-349: nút chế độ có thêm Kanban (bảng 5 cột: work-v3-kanban.tsx).
// OGS-364: màu, bo góc, cỡ chữ, khoảng cách theo CSS mockup My Task Studio (số đo: work-v3-style.ts) — đầu trang (.hero), tab (.tabs),
// thẻ số (.stat), thanh tìm (.listtop), tiến độ (.progress), bảng (.listScroll / .compactTable / .compactRow / .group-head).
// OGS-351 (mockup My Task Studio — điện thoại ≤ 900px dùng chung các khối này): tab "▤ Công việc" · "▣ Hộp xử lý" + bộ đếm, nút "＋ Việc
// mới" xếp dọc dưới tab; ô tìm chiếm cả hàng; bảng cuộn ngang trong khung (rộng tối thiểu 760px), ô tick + cột Tên việc đứng yên khi cuộn,
// ô tick to 44px; ≤ 420px chữ tab 13px, thẻ số padding 10px. Hộp xử lý: tiêu đề + dòng phụ, nhóm nút lọc kiểu segmented (.seg).
// OGS-334: ô "Sắp xếp: Theo hạn / Tự xếp" (SortSelect). Tự xếp → bảng thêm cột tay nắm đầu dòng (đứng yên khi cuộn ngang); mỗi khối là 1 nhóm
// kéo riêng (khối kéo dùng chung: src/components/sortable). Kéo không đổi PIC / Ngày làm / trạng thái — màn cha lưu thứ tự.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40";

export type WorkPageSection = "tasks" | "inbox";

/**
 * Tên trạng thái trên màn Công việc V3 (bảng, Kanban, thông báo đổi trạng thái): trạng thái chờ ghi «Đang chờ» cho khớp thẻ số «Đang chờ»
 * (Anna chốt 28/12 — thay «Waiting» / «Tạm hoãn»). Màn khác vẫn dùng STATUS_LABEL chung.
 */
export const V3_STATUS_LABEL = (tFormat: Translate, tV3: Translate): Record<WorkItemStatus, string> => ({
  ...STATUS_LABEL(tFormat),
  BLOCKED: tV3("trangThaiCho"),
});

// ---------- Tab + nút Việc mới ----------

/**
 * OGS-364 — .hero của mockup: trái là dòng mô tả trang (tiêu đề "Công việc" do khung OS in — OGS-231), phải là nút "＋ Việc mới"
 * (button.primary), canh đáy.
 */
export function WorkHero({ intro, onCreate }: { intro?: ReactNode; onCreate: () => void }) {
  const t = useTranslations("components.myTasks.workV3");
  return (
    // OGS-351: điện thoại ẩn hàng này (mô tả ẩn, nút Việc mới nằm dưới tab — WorkPageTabs).
    <div className="mb-[23px] flex min-w-0 items-end justify-between gap-[18px] max-[900px]:hidden" data-work-hero>
      <div className="min-w-0 text-[15px] text-[#657168]">{intro}</div>
      <button type="button" onClick={onCreate} aria-haspopup="dialog" className={MT_BUTTON_PRIMARY} data-work-create>
        <Plus size={16} strokeWidth={2.5} aria-hidden />
        {t("viecMoi")}
      </button>
    </div>
  );
}

/** OGS-364 — .tabs của mockup: nút nền trong, tab đang chọn nền xanh đậm chữ trắng; số Hộp xử lý trong ô .counter. */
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
  /** OGS-351: nút "＋ Việc mới" dưới tab — chỉ hiện ở điện thoại (≤ 900px). */
  onCreate?: () => void;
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
    <>
      <div
        role="tablist"
        aria-label={t("tabsAria")}
        onKeyDown={onKeyDown}
        // .tabs; ≤ 900px (OGS-351 + @media mockup): tab chia đều hàng, padding 10px, cao 44px, cách dưới 12px; ≤ 420px chữ 13px.
        className="mb-[18px] flex min-w-0 gap-[9px] border-b border-[#e3e9e1] pb-[13px] max-[900px]:mb-3"
        data-work-tabs-row
      >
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
              className={cn(
                "inline-flex shrink-0 items-center whitespace-nowrap rounded-[9px] border-0 px-4 py-3 text-[15px] leading-[1.45] transition-colors",
                "max-[900px]:min-h-11 max-[900px]:flex-1 max-[900px]:justify-center max-[900px]:p-[10px] max-[420px]:text-[13px]",
                MT_FOCUS,
                active ? "bg-[#163524] font-bold text-white" : "bg-transparent font-[640] text-[#657168] hover:text-[#17241c]",
              )}
            >
              <span aria-hidden className="mr-1">
                {tab === "tasks" ? "▤" : "▣"}
              </span>
              {tab === "tasks" ? t("tabCongViec") : t("tabHopXuLy")}
              {tab === "inbox" && (
                <span
                  className={cn(
                    "ml-[7px] inline-block min-w-6 rounded-[20px] px-1.5 py-px text-center text-[12px] tabular-nums",
                    active ? "bg-[#ffffff30] text-white" : "bg-[#dbe8da] text-[#23623d]",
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
      {/* OGS-351: điện thoại — "＋ Việc mới" cả hàng dưới tab (máy tính: nút nằm ở đầu trang — WorkHero). */}
      {onCreate && (
        <button
          type="button"
          onClick={onCreate}
          aria-haspopup="dialog"
          className={cn(MT_BUTTON_PRIMARY, "mb-3 h-11 w-full justify-center min-[901px]:hidden max-[420px]:text-[13px]")}
          data-work-create-mobile
        >
          <Plus size={16} strokeWidth={2.5} aria-hidden />
          {t("viecMoi")}
        </button>
      )}
    </>
  );
}

// ---------- 4 thẻ số ----------

/** .stat b + .stat.red / .amber / .green */
const CARD_TONE: Record<V3Card, string> = {
  open: "text-[#17241c]",
  overdue: "text-[#b94643]",
  waiting: "text-[#a46b16]",
  done: "text-[#23623d]",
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
    <div role="group" aria-label={t("cardsAria")} className="my-[13px] grid grid-cols-2 gap-[10px] min-[851px]:grid-cols-4" data-work-cards>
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
            // .stat (+ .active = button.active + .stat.active của mockup: viền #a7c1ad, viền trong #4a805a, nền #f7fbf6, chữ đậm).
            className={cn(
              "relative flex min-w-0 flex-col overflow-hidden whitespace-normal rounded-[12px] border bg-white p-[14px] text-left leading-[1.45] text-[#17241c] transition-colors max-[420px]:p-[10px]",
              MT_FOCUS,
              active ? "border-[#a7c1ad] bg-[#f7fbf6] font-bold shadow-[inset_0_0_0_1px_#4a805a]" : "border-[#e3e9e1] hover:border-[#a6b9a7]",
            )}
          >
            <span className="block text-[13px] text-[#657168]">{t(`card.${card}`)}</span>
            <b className={cn("mt-[7px] block text-[27px] font-bold leading-[1.1] tabular-nums", CARD_TONE[card])} data-work-card-count={card}>
              {load === "loading" ? (
                <>
                  <span className="inline-block h-[30px] w-8 animate-pulse rounded bg-[#eef1ed] align-middle" aria-hidden />
                  <span className="sr-only">{t("dangTai")}</span>
                </>
              ) : load === "error" ? (
                <span aria-label={t("chuaTaiDuoc")}>—</span>
              ) : (
                counts[card]
              )}
            </b>
            <small className="mt-[5px] block text-[11px] text-[#657168]">{t(`cardHint.${card}`)}</small>
          </button>
        );
      })}
    </div>
  );
}

// ---------- Hàng công cụ ----------

export function WorkSearch({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  /** OGS-437: chữ gợi ý riêng của màn (tab Công việc Khách hàng / FIN / People). Thiếu = chữ của My Work. */
  placeholder?: string;
  ariaLabel?: string;
}) {
  const t = useTranslations("components.myTasks.workV3");
  return (
    // .listtop .search: giãn hết phần còn lại, tối thiểu 160px (≤ 900px: cả hàng); ô nhập nền #f8faf7, viền --line, bo 9px.
    <div className="relative min-w-[160px] flex-1 max-[900px]:basis-full" data-work-search>
      <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#657168]" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? t("timViec")}
        aria-label={ariaLabel ?? t("timViecAria")}
        maxLength={100}
        className={cn(
          "w-full appearance-none rounded-[9px] border border-[#e3e9e1] bg-[#f8faf7] py-[9px] pl-[34px] pr-9 text-[15px] leading-[1.45] text-[#17241c] placeholder:text-[#8a958c] max-[900px]:h-11 max-[900px]:text-[16px] [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none",
          MT_FOCUS,
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t("xoaTuKhoa")}
          title={t("xoaTuKhoa")}
          className={cn("absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#657168] hover:text-[#17241c]", MT_FOCUS)}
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
    <div className={cn("min-w-0", fullWidth ? "w-full" : "shrink-0")} data-work-group-by={current}>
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
            <span className="min-w-0 truncate text-left">{t("nhomTheoValue", { name: tBlocks(`kieu.${current}`) })}</span>
            <ChevronDown size={14} aria-hidden className="shrink-0 text-[#657168]" />
          </>
        }
        // .listtop select: 8px 11px, viền --line, bo 9px, nền trắng, chữ --ink. OGS-351: khối Bộ lọc điện thoại — giãn hết ô, cao 44px.
        triggerClassName={cn(
          "inline-flex items-center gap-1.5 rounded-[9px] border border-[#e3e9e1] bg-white px-[11px] py-2 text-[15px] leading-[1.45] text-[#17241c] transition-colors hover:border-[#a6b9a7] max-[900px]:min-h-11",
          fullWidth ? "w-full justify-between" : "max-w-[240px]",
          MT_FOCUS,
        )}
      />
    </div>
  );
}

/** OGS-334: ô chọn "Sắp xếp: Theo hạn / Tự xếp" (lựa chọn lưu theo từng người — màn cha lưu). Kiểu ô giống "Nhóm theo" (OGS-364). */
export function SortSelect({ value, onChange, fullWidth = false }: { value: MyWorkSort; onChange: (value: MyWorkSort) => void; fullWidth?: boolean }) {
  const t = useTranslations("components.myTasks.workV3");
  const options = MY_WORK_SORTS.map((s) => ({ value: s, label: t(`sort.${s}`) }));
  return (
    <div className={cn("min-w-0", fullWidth ? "w-full" : "shrink-0")} data-work-sort={value}>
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
            <span className="min-w-0 truncate text-left">{t("sapXepValue", { name: t(`sort.${value}`) })}</span>
            <ChevronDown size={14} aria-hidden className="shrink-0 text-[#657168]" />
          </>
        }
        triggerClassName={cn(
          "inline-flex items-center gap-1.5 rounded-[9px] border border-[#e3e9e1] bg-white px-[11px] py-2 text-[15px] leading-[1.45] text-[#17241c] transition-colors hover:border-[#a6b9a7] max-[900px]:min-h-11",
          fullWidth ? "w-full justify-between" : "max-w-[240px]",
          MT_FOCUS,
        )}
      />
    </div>
  );
}

/** OGS-364: thứ tự nút theo mockup — Danh sách · Lịch · Kanban (chỉ thứ tự hiển thị; V3_MODES trong model giữ nguyên). */
const MODE_ORDER: readonly V3Mode[] = (["list", "calendar", "kanban"] as const satisfies readonly V3Mode[]).filter((m) => V3_MODES.includes(m));
const MODES_SHOWN: readonly V3Mode[] = [...MODE_ORDER, ...V3_MODES.filter((m) => !MODE_ORDER.includes(m))];

export function WorkModeSwitch({ value, onChange }: { value: V3Mode; onChange: (value: V3Mode) => void }) {
  const t = useTranslations("components.myTasks.workV3");
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = MODES_SHOWN.indexOf(value);
    const next = MODES_SHOWN[(i + (e.key === "ArrowRight" ? 1 : -1) + MODES_SHOWN.length) % MODES_SHOWN.length];
    onChange(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-work-mode="${next}"]`)?.focus());
  };
  return (
    <div role="radiogroup" aria-label={t("cheDoXem")} onKeyDown={onKeyDown} className={cn(MT_SEG, "max-[900px]:w-full")}>
      {MODES_SHOWN.map((mode) => {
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
            className={cn(mtSegButton(selected), "justify-center max-[900px]:h-10 max-[900px]:flex-1")}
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
    // .progress + .bar của mockup.
    <div className="flex items-center gap-3 border-b border-[#e3e9e1] px-4 py-[13px] text-[13px] text-[#657168]" data-work-progress>
      <span className="shrink-0">{label}</span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
        className="h-[7px] min-w-0 flex-1 overflow-hidden rounded-[6px] bg-[#e8eee7]"
      >
        <div className="h-full rounded-[6px] bg-[#50986b] transition-[width] duration-200" style={{ width: `${progress.percent}%` }} />
      </div>
      <strong className="shrink-0 font-bold tabular-nums">{t("tienDoValue", { done: progress.done, total: progress.total, percent: progress.percent })}</strong>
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

// 7 cột cố định ở mọi phạm vi / kiểu nhóm của My Work (OGS-364 — mockup My Task Studio, bỏ cột PIC thêm): ô tick · Tên việc · Brand · Status ·
// Ưu tiên · Deadline · Mã task (cuối). OGS-437: cột / lưới / lớp đứng yên ở work-table-model.ts — bảng chọn được cột Brand (tab Công việc
// Khách hàng / FIN / People trên điện thoại dùng chung bảng này), mặc định đúng 7 cột của My Work.

/** .badge (+ .wait vàng, .ai tím của mockup; Hoàn thành nền --soft chữ --green). */
const STATUS_TONE: Record<WorkItemStatus, string> = {
  TODO: "bg-[#eef1ed] text-[#566358]",
  IN_PROGRESS: "bg-[#eef1ed] text-[#566358]",
  BLOCKED: "bg-[#fff1d7] text-[#9b680e]",
  IN_REVIEW: "bg-[#eee8fb] text-[#7652b5]",
  DONE: "bg-[#e8f1e8] text-[#23623d]",
  CANCELLED: "bg-[#eef1ed] text-[#566358]",
};

/** .priorityCell P0 / P1 / P2 (chấm 7px). P3 dùng màu mặc định của mockup. */
const PRIORITY_META: Record<Priority, { code: string; text: string; dot: string }> = {
  CRITICAL: { code: "P0", text: "text-[#a73337]", dot: "bg-[#bf4145]" },
  HIGH: { code: "P1", text: "text-[#a46b16]", dot: "bg-[#d1a245]" },
  MEDIUM: { code: "P2", text: "text-[#576758]", dot: "bg-[#91a294]" },
  LOW: { code: "P3", text: "text-[#576758]", dot: "bg-[#c6d0c7]" },
};

/** Màu chấm đầu khối không có màu riêng. */
export const WORK_BLOCK_NEUTRAL = "#94A3B8";
const NEUTRAL = WORK_BLOCK_NEUTRAL;

/** Chữ tắt từ chữ đầu của từ đầu + từ cuối (mockup: «Chưa có hạn» → «CH»). */
function wordInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : "";
  return (first + last).toLocaleUpperCase();
}

/** Đầu khối: tên · avatar chữ tắt (PIC) hoặc chấm màu. */
export interface WorkBlockHead {
  name: string;
  avatar: string | null;
  color: string;
  /** OGS-437: chữ gợi ý nhỏ sau tên khối (People: gợi ý của nhóm Backlog). */
  hint?: string;
}

/** Tên + biểu tượng đầu khối (PIC: avatar chữ tắt; khác: chấm màu). */
function useBlockHead(): (block: V3Block<MyWorkEntry>) => WorkBlockHead {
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
        // OGS-364: nhóm việc không hạn tên «Chưa có hạn» (cách gom giữ nguyên — my-work-v3-model.ts).
        return { name: t("chuaCoHan"), avatar: wordInitials(t("chuaCoHan")), color: NEUTRAL };
      case "all":
        return { name: t("tatCaViec"), avatar: null, color: NEUTRAL };
      case "area":
        // OGS-307: khối FIN / Client / People / OS chỉ dùng ở điện thoại — bảng V3 nhóm theo Không gian bằng kind "space".
        return { name: tBlocks(`khoi.${block.area ?? "os"}`), avatar: null, color: NEUTRAL };
    }
  };
}

function HeaderRow({ layout, columns }: { layout: WorkTableLayout; columns: WorkTableColumns }) {
  const t = useTranslations("components.myTasks.workV3");
  return (
    <div role="row" className={cn(layout.grid, "border-b border-[#e3e9e1] bg-white px-[9px] pb-2 pt-3 text-[12px] font-[720] leading-[1.2] text-[#58665a]")}>
      {/* Ô tiêu đề phải nằm trong lưới (không sr-only chính ô) — chỉ ẩn chữ, nếu không các tiêu đề sau dồn lệch 1 cột. */}
      {layout.sortable && (
        <span role="columnheader" className={cn(WORK_TABLE_STICKY_HANDLE, "flex items-center")}>
          <span className="sr-only">{t("col.keo")}</span>
        </span>
      )}
      <span role="columnheader" className={cn(layout.tick, "flex items-center")}>
        <span className="sr-only">{t("col.tick")}</span>
      </span>
      <span role="columnheader" className={cn(layout.name, "flex items-center")}>
        {t("col.ten")}
      </span>
      {columns.brand && <span role="columnheader">{t("col.brand")}</span>}
      <span role="columnheader">{t("col.status")}</span>
      <span role="columnheader">{t("col.uuTien")}</span>
      <span role="columnheader">{t("col.deadline")}</span>
      <span role="columnheader" className="text-right">
        {t("col.ma")}
      </span>
    </div>
  );
}

/** 1 dòng của khối: việc · OGS-437: `nested` = việc con nằm ngay dưới việc cha (tab Công việc Khách hàng — thụt vào, "↳"). */
export interface WorkRowsItem {
  entry: MyWorkEntry;
  nested?: boolean;
}

function TaskRow({
  entry,
  nested,
  hideCustomer,
  parentNote,
  columns,
  layout,
  today,
  overdue,
  active,
  onOpen,
  rowOpens,
  waitingAsBlocked,
  tick,
  complete,
  touch,
  sort,
}: {
  entry: MyWorkEntry;
  /** OGS-437: việc con dưới việc cha — thụt vào + "↳"; ô Brand / Mã task để trống như bảng máy tính của tab. */
  nested: boolean;
  /** Khối đã mang tên khách → ô Brand không lặp tên khách. */
  hideCustomer: boolean;
  /** Khối Khách hàng: việc con hiện "thuộc <việc cha>". */
  parentNote: boolean;
  columns: WorkTableColumns;
  layout: WorkTableLayout;
  today: Ymd;
  overdue: boolean;
  active: boolean;
  onOpen: (entry: MyWorkEntry) => void;
  /** OGS-437: bấm cả dòng để mở chi tiết (tab FIN / People); mặc định chỉ tên việc + mã task. */
  rowOpens: boolean;
  /** OGS-437: việc cha có cờ chờ hiện "Đang chờ" (tab Khách hàng / FIN / People); mặc định tắt (My Work). */
  waitingAsBlocked: boolean;
  /** OGS-437: có ô tick (người chỉ xem ở 3 tab: ô trống). */
  tick: boolean;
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
  const brandCell = v3BrandCell(entry, hideCustomer || columns.brand === "brand");
  const parentTitle = parentNote && entry.kind === "subtask" ? entry.parent.title : null;
  const priority = PRIORITY_META[entry.priority];
  const status = workRowStatus(entry, waitingAsBlocked);
  const dash = <span className="text-[#b5beb6]">—</span>;
  const open = () => onOpen(entry);
  return (
    // .compactRow: cao tối thiểu 40px, 7px 9px, viền dưới #edf0ec, chữ 13px; rê chuột nền #f7faf6.
    <div
      role="row"
      data-work-row={entry.kind}
      data-task-id={entry.id}
      data-work-row-nested={nested ? "" : undefined}
      {...sort?.row}
      data-work-row-lifted={sort?.lifted ? "" : undefined}
      onClick={rowOpens ? open : undefined}
      className={cn(
        layout.grid,
        "min-h-10 border-b border-[#edf0ec] px-[9px] py-[7px] text-[13px] max-[900px]:min-h-[43px]",
        rowOpens && "cursor-pointer",
        sort?.lifted ? "rounded-md bg-white shadow-lg ring-1 ring-[#80b499]" : "transition-colors",
        !sort?.lifted && (active ? "bg-[#e8f1e8]" : "bg-white hover:bg-[#f7faf6]"),
      )}
    >
      {layout.sortable && sort && (
        <span role="cell" className={cn(WORK_TABLE_STICKY_HANDLE, "flex items-center")}>
          <SortHandle handle={sort.handle} label={t("keoDoiThuTu", { title: entry.title })} hint={t("keoGoiY")} className="-ml-[9px] w-[calc(100%+9px)]" />
        </span>
      )}
      <span role="cell" className={cn(layout.tick, "flex items-center")}>
        {tick && <TaskTick entry={entry} handlers={complete?.(entry)} size={touch ? "lg" : "md"} />}
      </span>
      <span role="cell" className={cn(layout.name, "flex min-w-0 items-center gap-1.5")}>
        {nested && (
          <span aria-hidden className="shrink-0 pl-3 text-[#849084]" data-work-row-sub-mark>
            ↳
          </span>
        )}
        <button
          type="button"
          onClick={open}
          aria-haspopup="dialog"
          title={entry.title}
          className={cn(
            "block min-w-0 max-w-full truncate rounded border-0 bg-transparent p-0 text-left text-[13px] font-[650]",
            MT_FOCUS,
            closed ? "text-[#8a958c] line-through decoration-[#b5beb6]" : "text-[#17241c] hover:text-[#23623d]",
          )}
          data-work-row-title
        >
          {entry.title}
        </button>
        {parentTitle && (
          <span className="min-w-0 max-w-[50%] shrink-0 truncate text-[11px] text-[#849084]" title={t("thuocViecCha", { title: parentTitle })} data-work-row-parent>
            {t("thuocViecCha", { title: parentTitle })}
          </span>
        )}
      </span>
      {columns.brand && (
        <span role="cell" className="min-w-0 truncate font-semibold text-[#415c47]" title={(!nested && brandCell.label) || undefined} data-work-row-brand>
          {!nested && brandCell.label ? (
            <>
              {brandCell.brand}
              {brandCell.brand && brandCell.customer && <span className="text-[#849084]"> · </span>}
              {brandCell.customer && (
                <span className="font-normal text-[#657168]" data-work-row-customer>
                  {brandCell.customer}
                </span>
              )}
            </>
          ) : (
            dash
          )}
        </span>
      )}
      <span role="cell" className="min-w-0">
        <span
          className={cn("inline-block max-w-full truncate whitespace-nowrap rounded-[6px] px-1.5 py-[3px] text-center text-[12px] leading-[1.45]", STATUS_TONE[status])}
          data-work-row-status={status}
        >
          {V3_STATUS_LABEL(tFormat, t)[status]}
        </span>
      </span>
      <span role="cell" className={cn("inline-flex items-center gap-[5px] text-[12px] font-[720]", priority.text)} title={PRIORITY_LABEL(tFormat)[entry.priority]} data-work-row-priority={priority.code}>
        <span aria-hidden className={cn("h-[7px] w-[7px] shrink-0 rounded-full", priority.dot)} />
        {priority.code}
      </span>
      <span
        role="cell"
        className={cn("whitespace-nowrap font-[640] tabular-nums", overdue ? "text-[#b94643]" : "text-[#17241c]")}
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
      <span role="cell" className="min-w-0 justify-self-end text-right">
        {entry.key && !nested ? (
          <button
            type="button"
            onClick={open}
            aria-label={t("moViec", { code: entry.key })}
            className={cn(
              "max-w-full truncate rounded border-0 bg-transparent p-0 text-right text-[12px] tracking-[.01em] text-[#5e6f62] hover:text-[#23623d] hover:underline",
              MT_FOCUS,
            )}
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

/**
 * OGS-437 — 1 khối của bảng dùng chung. `head` null = không đầu khối (Không nhóm). `count` = chữ bên phải đầu khối (My Work: "N việc hiển
 * thị · M xong"; tab Khách hàng / FIN / People giữ "x/y xong").
 */
export interface WorkRowsBlock {
  key: string;
  kind: string;
  head: WorkBlockHead | null;
  count: string;
  rows: readonly WorkRowsItem[];
  /** OGS-345: tên khối đã là tên khách → ô Brand không lặp tên khách. */
  hideCustomer?: boolean;
  /** OGS-345: khối Khách hàng của My Work — việc con lẻ hiện "thuộc <việc cha>". */
  parentNote?: boolean;
}

type RowRender = (item: WorkRowsItem, sort: { row: SortableRowProps; handle: SortableHandleProps; lifted: boolean } | null) => ReactNode;

/** Thân 1 khối = 1 nhóm kéo (OGS-334): chỉ kéo trong khối này; ra ngoài khối thì thả không được, dòng về chỗ cũ. */
function BlockRows({ block, id, sort, renderRow }: { block: WorkRowsBlock; id?: string; sort: WorkTableSort | null; renderRow: RowRender }) {
  const t = useTranslations("components.myTasks.workV3");
  const keys = block.rows.map((r) => entryKey(r.entry));
  const sortable = useSortableRows({
    ids: keys,
    disabled: !sort,
    onReorder: (next, moved) => sort?.onReorder(block.key, next, moved),
    movedMessage: (position, total) => t("daChuyenViTri", { position, total }),
  });
  if (!sort) return <div id={id}>{block.rows.map((item) => renderRow(item, null))}</div>;
  return (
    <div id={id} ref={sortable.containerRef} className="relative">
      {block.rows.map((item) => {
        const key = entryKey(item.entry);
        return renderRow(item, { row: sortable.rowProps(key), handle: sortable.handleProps(key), lifted: sortable.liftedId === key });
      })}
      <SortIndicator top={sortable.indicator} />
      <span className="sr-only" aria-live="polite">
        {sortable.liveMessage}
      </span>
    </div>
  );
}

/**
 * OGS-437 — bảng 1 dòng / việc dùng chung: My Work (qua WorkTable, cấu hình mặc định) + bản điện thoại của tab Công việc ở Khách hàng, FIN,
 * People. 1 hàng tiêu đề cột + các khối (đầu khối: mũi tên thu gọn · avatar / chấm · tên · chữ số). Rộng hẹp → cuộn ngang, không mất cột;
 * ô tick + Tên việc đứng yên.
 */
export function WorkRowsTable({
  blocks,
  collapsed,
  onToggle,
  today,
  now,
  activeKey,
  onOpen,
  complete,
  touch = false,
  sort = null,
  columns = WORK_TABLE_DEFAULT_COLUMNS,
  tick = true,
  rowOpens = false,
  waitingAsBlocked = false,
  overdueOf = isOverdueEntry,
  fitHead = false,
}: {
  blocks: readonly WorkRowsBlock[];
  collapsed: ReadonlySet<string>;
  onToggle: (key: string) => void;
  today: Ymd;
  now: Date;
  activeKey: string | null;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** OGS-351: điện thoại — ô tick to (vùng chạm 44px). */
  touch?: boolean;
  /** OGS-334: Tự xếp — có cột tay nắm, kéo đổi thứ tự trong từng khối. null = không tay nắm. */
  sort?: WorkTableSort | null;
  /** OGS-437: cột Brand (mặc định My Work: "Nhãn · Khách"). */
  columns?: WorkTableColumns;
  /** OGS-437: có ô tick (false = người chỉ xem). */
  tick?: boolean;
  /** OGS-437: bấm cả dòng để mở chi tiết. */
  rowOpens?: boolean;
  /** OGS-437: việc cha có cờ chờ hiện "Đang chờ" như thẻ số / ô lọc của tab (mặc định tắt — My Work hiện đúng trạng thái). */
  waitingAsBlocked?: boolean;
  /** OGS-437: luật quá hạn của màn (mặc định luật My Work). */
  overdueOf?: (entry: MyWorkEntry, now: Date) => boolean;
  /**
   * OGS-437: đầu khối ở điện thoại rộng bằng khung cuộn của bảng (tab nằm trong khung hẹp hơn trang) — mặc định rộng theo khung nhìn
   * trừ lề trang My Work.
   */
  fitHead?: boolean;
}) {
  const t = useTranslations("components.myTasks.workV3");
  const tBlocks = useTranslations("components.myTasks.myWorkBlocks");
  const idPrefix = useId();
  const layout = workTableLayout(columns, sort !== null, touch);
  return (
    // .listScroll (cuộn ngang riêng trong khung) › .compactTable.
    <div className={cn("overflow-x-auto px-[9px] pb-2", fitHead && "@container")} data-work-table data-work-table-sort={sort ? "manual" : "due"}>
      <div role="table" aria-label={t("bangViec")} className={layout.min}>
        <div role="rowgroup">
          <HeaderRow layout={layout} columns={columns} />
        </div>
        {blocks.map((block) => {
          const renderRow: RowRender = (item, rowSort) => (
            <TaskRow
              key={entryKey(item.entry)}
              entry={item.entry}
              nested={item.nested === true}
              hideCustomer={block.hideCustomer === true}
              parentNote={block.parentNote === true}
              columns={columns}
              layout={layout}
              today={today}
              overdue={overdueOf(item.entry, now)}
              active={activeKey === entryKey(item.entry)}
              onOpen={onOpen}
              rowOpens={rowOpens}
              waitingAsBlocked={waitingAsBlocked}
              tick={tick}
              complete={complete}
              touch={touch}
              sort={rowSort}
            />
          );
          const head = block.head;
          if (!head) {
            return (
              <div role="rowgroup" key={block.key} data-work-block={block.key}>
                <BlockRows block={block} sort={sort} renderRow={renderRow} />
              </div>
            );
          }
          const open = !collapsed.has(block.key);
          const bodyId = `${idPrefix}-${block.key.replace(/[^A-Za-z0-9_-]/g, "-")}`;
          return (
            <div role="rowgroup" key={block.key} aria-label={head.name} data-work-block={block.key} data-work-block-kind={block.kind}>
              {/* .compactTable .group-head: nền #f9faf7, bo 9px, cách trên 8px, 6px 9px; avatar chữ tắt 23px; chữ số bên phải. */}
              <div role="row" className="mt-2">
                <span role="cell" className="block">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={bodyId}
                    onClick={() => onToggle(block.key)}
                    title={open ? tBlocks("thuGon", { name: head.name }) : tBlocks("moRong", { name: head.name })}
                    // OGS-351: điện thoại — đầu khối đứng yên khi cuộn ngang (rộng bằng khung nhìn, không theo bảng 760px).
                    className={cn(
                      "flex w-full min-w-0 items-center gap-[10px] rounded-[9px] border-0 bg-[#f9faf7] px-[9px] py-1.5 text-left text-[15px] leading-[1.45] transition-colors hover:bg-[#f2f5f0]",
                      "max-[900px]:sticky max-[900px]:left-0 max-[900px]:min-h-11",
                      fitHead ? "max-[900px]:w-[100cqw]" : "max-[900px]:w-[calc(100vw-2.5rem)]",
                      MT_FOCUS,
                    )}
                    data-work-block-toggle
                  >
                    <span className="flex min-w-0 items-center gap-2 font-[740] text-[#17241c]">
                      <ChevronDown size={14} aria-hidden className={cn("shrink-0 text-[#657168] transition-transform", open ? "" : "-rotate-90")} />
                      {head.avatar ? (
                        <span aria-hidden className={cn(MT_GAVATAR, "h-[23px] w-[23px]")}>
                          {head.avatar}
                        </span>
                      ) : (
                        <span aria-hidden className="grid h-[23px] w-[23px] shrink-0 place-items-center">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: head.color }} />
                        </span>
                      )}
                      <span className="min-w-0 truncate">{head.name}</span>
                      {head.hint && (
                        <span className="min-w-0 truncate text-[12px] font-normal text-[#849084]" title={head.hint} data-work-block-hint>
                          {head.hint}
                        </span>
                      )}
                    </span>
                    <span className="ml-auto shrink-0 text-[12px] tabular-nums text-[#657168]" data-work-block-count>
                      {block.count}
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

/**
 * Bảng việc của My Work: 1 hàng tiêu đề cột + các khối (đầu khối: mũi tên thu gọn · avatar / chấm · tên · "N việc hiển thị" + "· M xong" khi
 * có việc xong đang hiện — OGS-376). Khối "all" (Không nhóm) không có đầu khối. Rộng hẹp → cuộn ngang, không mất cột. OGS-437: vẽ bằng
 * WorkRowsTable với cấu hình mặc định (7 cột).
 */
export function WorkTable({
  blocks,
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
  const headOf = useBlockHead();
  const rowsBlocks: WorkRowsBlock[] = blocks.map((block) => ({
    key: block.key,
    kind: block.kind,
    head: block.kind === "all" ? null : headOf(block),
    // OGS-376: đếm theo dòng đang hiện — chỉ ghi "· M xong" khi có việc xong đang hiện.
    count: block.shownDone > 0 ? t("soViecKhoiXong", { shown: block.rows.length, done: block.shownDone }) : t("soViecKhoi", { shown: block.rows.length }),
    rows: block.rows.map((entry) => ({ entry })),
    hideCustomer: block.hideCustomer,
    parentNote: block.parentNote,
  }));
  return (
    <WorkRowsTable
      blocks={rowsBlocks}
      collapsed={collapsed}
      onToggle={onToggle}
      today={today}
      now={now}
      activeKey={activeKey}
      onOpen={onOpen}
      complete={complete}
      touch={touch}
      sort={sort}
    />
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
