"use client";

import { memo, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Video } from "lucide-react";
import { formatBlockRange, formatMinuteRange, formatMinutes } from "@/lib/calendar-time";
import type { LayoutSlot } from "@/lib/calendar-layout";
import type { TimeBlockItem } from "@/lib/time-block-types";
import { blockHeightPx, minutesToPx, type BlockPlacement } from "./calendar-constants";
import { subjectColor } from "./calendar-colors";
import { useCalendarColorMode } from "./calendar-color-mode";
import { useNowMinute } from "./calendar-hooks";
import { TaskMarker, useTaskMarker } from "./calendar-task-colors";
import { CalendarTypeIcon } from "./calendar-type-icon";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";

export type BlockDragMode = "move" | "resize";

interface CalendarBlockProps {
  placement: BlockPlacement;
  slot: LayoutSlot | undefined;
  onOpen: (blockId: string) => void;
  onDragStart: (e: ReactPointerEvent<HTMLButtonElement>, placement: BlockPlacement, mode: BlockDragMode) => void;
}

// Ngưỡng chiều cao (px) để mỗi dòng chữ hiện TRỌN — không để dòng bị cắt nửa ở mép dưới khối (đệm 8, dòng 16 / 18).
/** Thấp hơn (≤ 45 phút) → 1 dòng kiểu Google: "Tiêu đề, 08:15". */
const COMPACT_HEIGHT_PX = 42;
/** Từ ngưỡng này tiêu đề được 2 dòng (8 + 32 + dòng giờ 18). */
const TWO_LINE_TITLE_HEIGHT_PX = 58;
/** Đủ cao mới hiện dòng công việc (8 + 32 + 18 + 18). */
const WORK_ITEM_ROW_HEIGHT_PX = 76;
/** Khối subtask: đủ cao mới hiện dòng giờ dưới dòng việc cha (8 + 16 + 18 + 18). */
const SUBTASK_TIME_ROW_HEIGHT_PX = 60;

/** Khối màu (calendar-colors) — viền trắng 1px tách các khối chồng giờ; focus = vòng đậm. */
const BLOCK_BASE =
  "@container group absolute flex flex-col overflow-hidden rounded-[5px] px-1.5 text-left ring-1 ring-white outline-none transition-colors focus-visible:z-[15] focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-1 data-[dragging=true]:transition-none";

/** Subtask ưu tiên: tên subtask là tiêu đề, việc cha là ngữ cảnh. */
function headline(block: TimeBlockItem): string {
  return block.subtask?.title ?? block.title;
}

/** "APP-312 · thuộc APP-241 Tên việc cha" — tooltip / aria-label của khối subtask (đủ mã). */
function subtaskContext(t: Translate, block: TimeBlockItem): string | null {
  if (!block.subtask) return null;
  const parent = block.workItem ? [block.workItem.key, block.workItem.title].filter(Boolean).join(" ") : null;
  return [block.subtask.key, parent ? t("thuoc", { parent }) : null].filter(Boolean).join(" · ") || null;
}

/** "thuộc Tên việc cha" — dòng phụ hiện trên khối subtask: bỏ mã cho đỡ tốn chỗ (mã vẫn ở tooltip / aria-label). */
function subtaskContextShort(t: Translate, block: TimeBlockItem): string | null {
  if (!block.subtask || !block.workItem) return null;
  return t("thuoc2", { title: block.workItem.title });
}

/** % hoàn thành của việc gắn khối (subtask ưu tiên); khối riêng / dữ liệu cũ → null. */
function blockProgress(block: TimeBlockItem): number | null {
  const task = block.subtask ?? block.workItem;
  return task?.progress ?? null;
}

function isDone(block: TimeBlockItem): boolean {
  return (block.subtask ?? block.workItem)?.status === "DONE";
}

/** Kiểu khối theo trạng thái việc (như Google: màu = nhóm, kiểu = trạng thái): chưa làm = viền, đang làm / khối riêng = đặc. */
function isTodo(block: TimeBlockItem): boolean {
  return (block.subtask ?? block.workItem)?.status === "TODO";
}

function blockAriaLabel(t: Translate, placement: BlockPlacement, done: boolean, locale: AppLocale): string {
  const { block } = placement;
  const parts = [
    headline(block),
    formatBlockRange(new Date(block.startAt), new Date(block.endAt), locale),
    block.subtask ? `subtask ${subtaskContext(t, block)}` : block.workItem?.key ? t("congViec", { key: block.workItem.key }) : null,
    block.subtask && block.title !== block.subtask.title ? block.title : null,
    block.attendees.length > 0 ? t("nguoiThamGia", { value: block.attendees.length + 1 }) : null,
    block.meetUrl ? t("coGoogleMeet") : null,
    !done && blockProgress(block) !== null ? t("hoanThanh", { value: blockProgress(block) ?? "" }) : null,
    done ? t("daXong") : null,
    block.canEdit ? null : t("chiXem"),
  ];
  return parts.filter(Boolean).join(", ");
}

/** Tooltip: tiêu đề · (subtask: mã + việc cha) · giờ. */
function blockTooltip(t: Translate, block: TimeBlockItem, locale: AppLocale): string {
  const lines = [headline(block), subtaskContext(t, block), formatBlockRange(new Date(block.startAt), new Date(block.endAt), locale)];
  if (block.subtask && block.title !== block.subtask.title) lines.push(block.title);
  const percent = blockProgress(block);
  if (percent !== null && !isDone(block)) lines.push(t("hoanThanh2", { percent }));
  if (block.attendees.length > 0) lines.push(t("thamGia", { value: [block.user, ...block.attendees].map((p) => p.name).join(", ") }));
  if (block.meetUrl) lines.push(t("coGoogleMeetMoSu"));
  return lines.filter(Boolean).join("\n");
}

/** Dòng việc của khối cao: icon loại + % hoàn thành (không hiện mã việc — mã ở tooltip / aria-label). */
function WorkItemLine({ block, done }: { block: TimeBlockItem; done: boolean }) {
  const t = useTranslations("components.spaces.calendar.calendarBlock");
  const item = block.workItem;
  if (!item) return null;
  const percent = blockProgress(block);
  return (
    <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] leading-4 @max-[64px]:hidden">
      <span className="inline-flex shrink-0 rounded-[3px] bg-white p-px">
        <CalendarTypeIcon type={item.type} size={11} />
      </span>
      <span data-block-progress className="truncate font-semibold tabular-nums">
        {done ? t("daXong2") : percent !== null ? `${percent}%` : item.title}
      </span>
    </span>
  );
}

/** Thanh tiến độ mảnh ở đáy khối gắn việc (chưa xong) — cùng màu chữ của khối (đặc: trắng · viền: màu khối). */
function ProgressBar({ percent }: { percent: number }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]">
      <span className="absolute inset-0 bg-current opacity-25" />
      <span className="relative block h-full bg-current" style={{ width: `${percent}%` }} />
    </span>
  );
}

/**
 * Dòng giờ của khối. `[data-block-time]` được grid-gestures ghi đè chữ xem trước lúc kéo → con của nó PHẢI là 1 chuỗi
 * duy nhất: React khi đó ghi lại chữ thẳng lên phần tử. Viết `{a} – {b}` (nhiều nút chữ) → React giữ các nút chữ đã
 * bị gỡ, kéo xong dòng giờ đứng yên ở giờ cũ tới khi tải lại trang.
 */
function TimeLine({ startMin, endMin }: { startMin: number; endMin: number }) {
  return (
    <span className="mt-0.5 flex min-w-0 items-center text-[11px] leading-4 @max-[64px]:hidden">
      <span data-block-time className="truncate tabular-nums">
        {formatMinuteRange(startMin, endMin)}
      </span>
    </span>
  );
}

function Title({ text, done, clamp, meet = false }: { text: string; done: boolean; clamp: string; meet?: boolean }) {
  return (
    <span className="flex min-w-0 items-start gap-1">
      {done && <Check size={12} strokeWidth={3} aria-hidden className="mt-0.5 shrink-0" />}
      {meet && <Video size={12} aria-hidden data-block-meet className="mt-0.5 shrink-0" />}
      {/* Khối hẹp (nhiều khối chồng giờ) → 1 dòng "…" thay vì bẻ chữ giữa từ. */}
      <span
        className={`${clamp} min-w-0 break-words text-[12px] font-semibold leading-4 @max-[56px]:block @max-[56px]:truncate @max-[56px]:break-normal ${done ? "line-through" : ""}`}
      >
        {text}
      </span>
    </span>
  );
}

function BlockContent({ placement, height, done }: { placement: BlockPlacement; height: number; done: boolean }) {
  const t = useTranslations("components.spaces.calendar.calendarBlock");
  const { block, startMin, endMin } = placement;
  if (height < COMPACT_HEIGHT_PX) {
    return (
      <span className="flex min-w-0 items-center gap-1 text-[12px] leading-4">
        {done && <Check size={11} strokeWidth={3} aria-hidden className="shrink-0" />}
        <span className="min-w-0 truncate">
          <span className={`font-semibold ${done ? "line-through" : ""}`}>{headline(block)}</span>
          <span className="@max-[90px]:hidden">
            , <span data-block-time>{formatMinutes(startMin)}</span>
          </span>
        </span>
      </span>
    );
  }
  const context = subtaskContextShort(t, block);
  if (context) {
    return (
      <>
        <Title text={headline(block)} done={done} meet={Boolean(block.meetUrl)} clamp={height >= WORK_ITEM_ROW_HEIGHT_PX ? "line-clamp-2" : "line-clamp-1"} />
        <span data-subtask-context className="mt-0.5 truncate text-[11px] leading-4 opacity-80 @max-[56px]:hidden">
          {context}
        </span>
        {height >= SUBTASK_TIME_ROW_HEIGHT_PX && <TimeLine startMin={startMin} endMin={endMin} />}
      </>
    );
  }
  return (
    <>
      <Title text={block.title} done={done} meet={Boolean(block.meetUrl)} clamp={height >= TWO_LINE_TITLE_HEIGHT_PX ? "line-clamp-2" : "line-clamp-1"} />
      <TimeLine startMin={startMin} endMin={endMin} />
      {block.workItem && height >= WORK_ITEM_ROW_HEIGHT_PX && <WorkItemLine block={block} done={done} />}
    </>
  );
}

export const CalendarBlock = memo(function CalendarBlock({ placement, slot, onOpen, onDragStart }: CalendarBlockProps) {
  const t = useTranslations("components.spaces.calendar.calendarBlock");
  const locale = useAppLocale();
  const { block, startMin, endMin } = placement;
  const height = blockHeightPx(endMin - startMin);
  // Màu theo "Tô màu theo" của người xem (mặc định màu riêng của khối); kiểu khối theo trạng thái việc.
  const mode = useCalendarColorMode();
  const color = subjectColor({ color: block.color, epic: block.workItem?.epic, type: block.workItem?.type, userId: block.user.id }, mode);
  // Dải màu bên trái = màu của việc gắn khối (subtask: theo việc cha nếu chưa chọn riêng) — khớp chip hạn chót.
  const marker = useTaskMarker(block.workItem?.id, block.subtask?.id);
  const done = isDone(block);
  const progress = blockProgress(block);
  const outlined = !done && isTodo(block);
  const now = useNowMinute();
  const past = now !== null && new Date(block.endAt).getTime() <= now;
  const tone = outlined ? `${color.outline} ${color.outlineHover}` : `${color.fill} ${color.hover}`;
  // Đã xong: mờ rõ (+ ✓ + gạch ngang); đã qua giờ: hơi mờ (như "giảm độ sáng sự kiện đã qua" của Google).
  const dim = done ? "opacity-55" : past ? "opacity-75" : "";
  const left = slot?.left ?? 0;
  const width = slot?.width ?? 1;

  return (
    <button
      type="button"
      data-cal-block=""
      data-block-id={block.id}
      aria-label={blockAriaLabel(t, placement, done, locale)}
      title={blockTooltip(t, block, locale)}
      onClick={(e) => {
        // Vừa kéo xong → trình duyệt vẫn bắn click: bỏ qua (grid-gestures đánh dấu).
        if (e.currentTarget.dataset.suppressClick) return;
        e.currentTarget.focus();
        onOpen(block.id);
      }}
      onPointerDown={(e) => {
        // Không để cột ngày bắt đầu kéo-tạo khi bấm lên block.
        e.stopPropagation();
        if (!block.canEdit || e.button !== 0) return;
        const mode: BlockDragMode = (e.target as Element).closest("[data-resize-handle]") ? "resize" : "move";
        onDragStart(e, placement, mode);
      }}
      style={{
        top: minutesToPx(startMin),
        height,
        left: `calc(${left * 100}% + 1px)`,
        width: `calc(${width * 100}% - 3px)`,
      }}
      className={`${BLOCK_BASE} ${marker ? "pl-2.5" : ""} ${tone} ${dim} ${block.canEdit ? "cursor-pointer active:cursor-grabbing" : "cursor-default"} ${height < COMPACT_HEIGHT_PX ? "justify-center" : "py-1"}`}
    >
      <TaskMarker color={marker} />
      <BlockContent placement={placement} height={height} done={done} />
      {!done && progress !== null && <ProgressBar percent={progress} />}
      {block.canEdit && (
        <span
          data-resize-handle=""
          aria-hidden
          className="absolute inset-x-0 bottom-0 flex h-2 cursor-ns-resize items-end justify-center"
        >
          <span className="mb-0.5 h-0.5 w-6 rounded-full bg-current opacity-0 transition-opacity group-hover:opacity-70" />
        </span>
      )}
    </button>
  );
});
