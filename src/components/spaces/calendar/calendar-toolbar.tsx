"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, ListTodo, LoaderCircle, Plus } from "lucide-react";
import type { CalendarDeadline, TimeBlockItem } from "@/lib/time-block-types";
import { CalendarColorPicker } from "./calendar-color-picker";
import type { CalendarColorMode } from "./calendar-colors";
import { useTranslations } from "next-intl";

// Thanh công cụ kiểu Google Calendar (xem theo tuần) — không có sidebar, mọi điều khiển ở đây:
// "Hôm nay" · ‹ › · tiêu đề tuần ▾ (lịch tháng nhỏ) · Lịch của: … ▾ · Màu ▾ · Việc cần làm · + Tạo. Bố cục theo bề rộng
// KHUNG lịch (container query): ≥ 62rem 1 hàng; hẹp hơn 2 hàng. Khung càng hẹp nhãn càng gọn: nút bật / tắt chỉ còn icon
// (< 80rem, có tooltip), "Tạo" thu về icon (< 40rem). createDisabledReason → "+ Tạo" mờ, tooltip nêu lý do.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1";
const ICON_BTN = `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200 @max-md:w-8 @max-xs:w-7 ${FOCUS_RING}`;
const TOGGLE_BTN = `inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border text-[13px] font-medium transition-colors @max-md:w-8 @min-[80rem]:w-auto @min-[80rem]:px-3 ${FOCUS_RING}`;
const TOGGLE_ON = "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100";
const TOGGLE_OFF = "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900";
const TOGGLE_LABEL = "@max-[80rem]:sr-only";

interface CalendarToolbarProps {
  loading: boolean;
  tasksOpen: boolean;
  tasksId: string;
  /** Tiêu đề tuần — nút mở lịch tháng nhỏ (CalendarMonthPicker). */
  title: ReactNode;
  /** Ô "Lịch của: …" (PersonPicker) — null khi chỉ xem được lịch của mình. */
  personPicker: ReactNode;
  /** Bộ đếm "N chưa xếp lịch" (UnscheduledCounter) — null / ẩn khi không còn việc nào. */
  unscheduledCounter?: ReactNode;
  /** "Tô màu theo" của người xem + dữ liệu đang hiện (chú thích Epic). */
  colorMode: CalendarColorMode;
  onColorModeChange: (mode: CalendarColorMode) => void;
  blocks: readonly TimeBlockItem[];
  deadlines: readonly CalendarDeadline[];
  /** null = được tạo khối; có lý do → nút "+ Tạo" bị khoá (tooltip = lý do). */
  createDisabledReason: string | null;
  onToday: () => void;
  onStep: (direction: 1 | -1) => void;
  onToggleTasks: () => void;
  onCreate: () => void;
}

export function CalendarToolbar(props: CalendarToolbarProps) {
  const t = useTranslations("components.spaces.calendar.calendarToolbar");
  const { loading, tasksOpen } = props;
  const createDisabled = props.createDisabledReason !== null;
  return (
    <div className="@container shrink-0 border-b border-slate-200">
      <div className="flex flex-wrap items-center gap-2 px-2 py-2 @min-md:px-3">
        <div className="flex min-w-0 items-center gap-1 @max-[62rem]:basis-full">
          <button
            type="button"
            onClick={props.onToday}
            aria-keyshortcuts="t"
            title={t("veTuanNayT")}
            className={`mr-1 inline-flex h-9 shrink-0 items-center rounded-full border border-slate-300 bg-white px-4 text-[13px] font-semibold text-slate-800 transition-colors hover:bg-slate-50 active:bg-slate-100 @max-md:px-3 @max-xs:mr-0 @max-xs:px-2.5 ${FOCUS_RING}`}
          >
            {t("homNay")}
          </button>
          <button type="button" onClick={() => props.onStep(-1)} aria-label={t("tuanTruoc")} title={t("tuanTruocK")} className={ICON_BTN}>
            <ChevronLeft size={20} aria-hidden />
          </button>
          <button type="button" onClick={() => props.onStep(1)} aria-label={t("tuanSau")} title={t("tuanSauJ")} className={ICON_BTN}>
            <ChevronRight size={20} aria-hidden />
          </button>
          {props.title}
          {loading && <LoaderCircle size={16} role="status" aria-label={t("dangTaiLich")} className="shrink-0 animate-spin text-slate-500" />}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5 @max-md:gap-1">
          {props.unscheduledCounter}
          {props.personPicker}
          <CalendarColorPicker
            mode={props.colorMode}
            onChange={props.onColorModeChange}
            blocks={props.blocks}
            deadlines={props.deadlines}
            buttonClassName={`${TOGGLE_BTN} ${TOGGLE_OFF}`}
            labelClassName={TOGGLE_LABEL}
          />
          <button
            type="button"
            onClick={props.onToggleTasks}
            aria-expanded={tasksOpen}
            aria-controls={tasksOpen ? props.tasksId : undefined}
            title={t("viecCanLamKeoViec")}
            className={`${TOGGLE_BTN} ${tasksOpen ? TOGGLE_ON : TOGGLE_OFF}`}
          >
            <ListTodo size={16} aria-hidden className="shrink-0" />
            <span className={TOGGLE_LABEL}>{t("viecCanLam")}</span>
          </button>
          {/* aria-disabled (không phải disabled): vẫn focus / rê chuột được để đọc tooltip lý do. */}
          <button
            type="button"
            onClick={() => !createDisabled && props.onCreate()}
            aria-label={createDisabled ? t("taoSuKien", { createDisabledReason: props.createDisabledReason ?? "" }) : t("taoSuKien2")}
            aria-keyshortcuts={createDisabled ? undefined : "c"}
            aria-disabled={createDisabled || undefined}
            title={props.createDisabledReason ?? t("taoSuKienC")}
            className={`ml-0.5 inline-flex h-9 shrink-0 items-center gap-1 rounded-full pl-2.5 pr-3.5 text-[13px] font-semibold shadow-sm transition-colors @max-[40rem]:w-9 @max-[40rem]:justify-center @max-[40rem]:px-0 ${FOCUS_RING} ${
              createDisabled ? "cursor-not-allowed bg-slate-200 text-slate-500 shadow-none" : "bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800"
            }`}
          >
            <Plus size={18} aria-hidden className="shrink-0" />
            <span className="@max-[40rem]:sr-only">{t("tao")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
