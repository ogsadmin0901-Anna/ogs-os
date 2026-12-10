"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { type CalendarEventColor } from "@/lib/calendar-event-colors";
import { EMPTY_TASK_COLORS, parseTaskColors, taskColorKey, taskMarkerColor, type TaskColorMap } from "@/lib/calendar-task-colors";
import type { CalendarTaskRef } from "@/lib/time-block-types";
import { EVENT_COLOR_CHOICES, eventColor, type CalendarColor } from "./calendar-colors";
import { useTranslations } from "next-intl";

// Màu đánh dấu việc trên Calendar (src/lib/calendar-task-colors.ts): dải màu bên trái chip hạn chót / subtask / khối gắn
// việc — cùng việc (và subtask của nó) cùng màu để nhìn ra khối nào thuộc việc nào. Người xem tự đổi trong popup chi tiết
// việc → đổi ngay trên lưới; nhớ trên máy (localStorage theo tài khoản, như "Tô màu theo") — không thêm bảng DB.

interface TaskColorsValue {
  colors: TaskColorMap;
  /** Không có (ngoài trang Calendar) → không cho đổi màu. */
  setColor?: (task: CalendarTaskRef, color: CalendarEventColor | null) => void;
}

export const TaskColorsContext = createContext<TaskColorsValue>({ colors: EMPTY_TASK_COLORS });

export function useTaskColors(): TaskColorsValue {
  return useContext(TaskColorsContext);
}

/** Màu đánh dấu của việc gắn chip / khối; không gắn việc (hoặc việc bị ẩn — "Bận") → null. */
export function useTaskMarker(workItemId: string | null | undefined, subtaskId?: string | null): CalendarColor | null {
  const { colors } = useTaskColors();
  return workItemId ? eventColor(taskMarkerColor(colors, workItemId, subtaskId)) : null;
}

/** Dải màu bên trái (phần tử cha cần `relative overflow-hidden`); vạch trắng mảnh tách dải khỏi nền cùng màu. */
export function TaskMarker({ color }: { color: CalendarColor | null }) {
  if (!color) return null;
  return <span aria-hidden data-task-marker className={`pointer-events-none absolute inset-y-0 left-0 w-1 ${color.dot} shadow-[1px_0_0_rgba(255,255,255,0.9)]`} />;
}

const storageKey = (userId: string) => `arena-calendar-task-colors:${userId}`;
/** Đổi trong cùng tab (sự kiện `storage` chỉ tới các tab KHÁC). */
const CHANGE_EVENT = "arena-calendar-task-colors-change";
/** localStorage bị chặn → nhớ trong tab. */
const memory = new Map<string, string>();

function readRaw(userId: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(userId)) ?? memory.get(userId) ?? null;
  } catch {
    return memory.get(userId) ?? null;
  }
}

function writeRaw(userId: string, raw: string): void {
  memory.set(userId, raw);
  try {
    window.localStorage.setItem(storageKey(userId), raw);
  } catch {
    // Bị chặn → chỉ nhớ trong tab.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/**
 * Màu riêng của người xem, nhớ trên máy theo tài khoản (máy dùng chung vẫn tách từng người). Server / lúc hydrate = chưa
 * có màu riêng (màu mặc định) → không lệch HTML.
 */
export function useTaskColorsState(userId: string): TaskColorsValue {
  const raw = useSyncExternalStore(subscribe, () => readRaw(userId), () => null);
  const colors = useMemo(() => parseTaskColors(raw), [raw]);

  const setColor = useCallback(
    (task: CalendarTaskRef, color: CalendarEventColor | null) => {
      const key = taskColorKey(task);
      const next: Record<string, CalendarEventColor> = { ...parseTaskColors(readRaw(userId)) };
      // Xoá rồi thêm lại → mục vừa đổi thành mới nhất (giới hạn TASK_COLORS_MAX bỏ mục cũ nhất).
      delete next[key];
      if (color) next[key] = color;
      writeRaw(userId, JSON.stringify(parseTaskColors(JSON.stringify(next))));
    },
    [userId],
  );

  return useMemo(() => ({ colors, setColor }), [colors, setColor]);
}

/**
 * Ô chọn màu đánh dấu của 1 việc (popup chi tiết việc): 12 chấm màu + "Mặc định" (việc: màu tự gán; subtask: theo việc
 * cha). Radio group: ← → ↑ ↓ / Home / End đổi màu.
 */
export function TaskColorField({ task, workItemId, labelId }: { task: CalendarTaskRef; workItemId: string; labelId: string }) {
  const tlCalendarEventColor = useTranslations("common.calendarEventColor");
  const t = useTranslations("components.spaces.calendar.calendarTaskColors");
  const { colors, setColor } = useTaskColors();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  if (!setColor) return null;
  const isSubtask = task.kind === "subtask";
  const current = taskMarkerColor(colors, workItemId, isSubtask ? task.id : null);
  const custom = colors[taskColorKey(task)] !== undefined;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = EVENT_COLOR_CHOICES.findIndex((choice) => choice.key === current);
    const last = EVENT_COLOR_CHOICES.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (index <= 0 ? last : index - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    setColor(task, EVENT_COLOR_CHOICES[next].key);
    refs.current[next]?.focus();
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div role="radiogroup" aria-labelledby={labelId} onKeyDown={onKeyDown} className="flex flex-wrap items-center gap-1.5">
        {EVENT_COLOR_CHOICES.map((choice, index) => {
          const selected = choice.key === current;
          const label = tlCalendarEventColor(choice.key);
          return (
            <button
              key={choice.key}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={label}
              title={label}
              tabIndex={selected ? 0 : -1}
              onClick={() => setColor(task, choice.key)}
              className={`flex h-5 w-5 items-center justify-center rounded-full text-white transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 ${choice.color.dot} ${
                selected ? "ring-2 ring-slate-900/70 ring-offset-2" : ""
              }`}
            >
              {selected && <Check size={11} strokeWidth={3} aria-hidden />}
            </button>
          );
        })}
      </div>
      {custom && (
        <button
          type="button"
          onClick={() => setColor(task, null)}
          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
        >
          {isSubtask ? t("theoViecCha") : t("macDinh")}
        </button>
      )}
    </div>
  );
}
