"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Search, X } from "lucide-react";
import { searchWeekTasks } from "@/actions/work-week";
import { isYmd, type Ymd } from "@/lib/calendar-time";
import type { CalendarTask, CalendarWorkItemType, TimeBlockItem } from "@/lib/time-block-types";
import { errorMessage } from "./calendar-constants";
import { useDebouncedValue } from "./calendar-hooks";
import { INPUT_CLASS } from "./calendar-modal";
import { groupCalendarTasks, parentLabel, selectableTasks, type CalendarTaskParent } from "./calendar-task-groups";
import { CalendarItemIcon } from "./calendar-type-icon";
import { useTranslations } from "next-intl";

// Ô "Công việc liên quan" của form khối thời gian: combobox tìm việc (debounce), danh sách gợi ý
// portal ra document.body (fixed, z-[9999] như CustomSelect). CHỈ việc chưa xong của tuần chứa ngày sự kiện (như tab Công
// việc tuần — owner 2026-10-27: "Việc tuần này thôi"), gõ từ khoá để lọc. SUBTASK ưu tiên: subtask gom dưới việc cha (dòng cha chỉ là tiêu đề),
// chọn subtask → khối gắn subtaskId (server tự gắn việc cha).

export interface LinkedTask {
  id: string;
  key: string | null;
  title: string;
  type: CalendarWorkItemType | null;
  /** "subtask" → id là id subtask, `parent` = việc cha. */
  kind: "item" | "subtask";
  parent: CalendarTaskParent | null;
}

const SEARCH_DEBOUNCE_MS = 250;

export function toLinkedTask(
  task: Pick<CalendarTask, "id" | "key" | "title" | "type"> & Partial<Pick<CalendarTask, "kind" | "parent">>,
): LinkedTask {
  const kind = task.kind === "subtask" ? "subtask" : "item";
  return { id: task.id, key: task.key, title: task.title, type: task.type, kind, parent: kind === "subtask" ? (task.parent ?? null) : null };
}

/** Việc đang gắn với 1 khối (subtask ưu tiên, việc cha làm `parent`) — để mở form sửa. */
export function blockLinkedTask(block: TimeBlockItem): LinkedTask | null {
  const item = block.workItem;
  if (block.subtask) {
    const parent = item ? { id: item.id, key: item.key, title: item.title } : null;
    return { ...block.subtask, type: item?.type ?? null, kind: "subtask", parent };
  }
  return item ? toLinkedTask(item) : null;
}

/** Trường gửi server cho việc gắn kèm: subtask → subtaskId (workItemId do server đặt = việc cha). */
export function linkFields(task: LinkedTask | null): { workItemId: string | null; subtaskId: string | null } {
  if (!task) return { workItemId: null, subtaskId: null };
  return task.kind === "subtask" ? { workItemId: null, subtaskId: task.id } : { workItemId: task.id, subtaskId: null };
}

interface TaskPickerProps {
  inputId: string;
  labelId: string;
  /** Lịch đang xếp — ô trống gợi ý việc của người này. */
  person: string;
  /** Ngày của sự kiện → tuần để lọc việc. */
  day: Ymd;
  value: LinkedTask | null;
  onChange: (task: LinkedTask | null) => void;
}

interface PopoverPosition {
  top: number;
  left: number;
  width: number;
}

function useTaskSearch(open: boolean, query: string, person: string, day: Ymd) {
  const t = useTranslations("components.spaces.calendar.taskPicker");
  const [results, setResults] = useState<CalendarTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    // Ngày trong form đang trống / gõ dở → chưa tìm theo tuần.
    if (!isYmd(day)) return;
    let cancelled = false;
    setLoading(true);
    searchWeekTasks({ person, day, query })
      .then((tasks) => {
        if (cancelled) return;
        setResults(tasks);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setResults([]);
        setError(errorMessage(err, t("khongTimDuocCongViec")));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, query, person, day, t]);
  return { results, loading, error };
}

function TaskOption({
  task,
  id,
  active,
  nested = false,
  onPick,
  onHover,
}: {
  task: CalendarTask;
  id: string;
  active: boolean;
  nested?: boolean;
  onPick: () => void;
  onHover: () => void;
}) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      onClick={onPick}
      onMouseEnter={onHover}
      className={`flex cursor-pointer items-center gap-2 py-2 pr-3 text-[13px] ${nested ? "pl-6" : "pl-3"} ${active ? "bg-slate-100" : ""}`}
    >
      <CalendarItemIcon kind={task.kind} type={task.type} size={14} />
      {task.key && <span className="shrink-0 font-mono text-[11px] font-medium text-slate-600">{task.key}</span>}
      <span className="min-w-0 flex-1 truncate text-slate-800">{task.title}</span>
      {task.assignee && <span className="max-w-[35%] shrink-0 truncate text-[12px] text-slate-500">{task.assignee.name}</span>}
    </li>
  );
}

function SelectedTask({ labelId, task, onClear }: { labelId: string; task: LinkedTask; onClear: () => void }) {
  const t = useTranslations("components.spaces.calendar.taskPicker");
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 pl-3 pr-1.5"
    >
      <CalendarItemIcon kind={task.kind} type={task.type} size={14} />
      {task.key && <span className="shrink-0 font-mono text-[11px] font-medium text-slate-600">{task.key}</span>}
      <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800">{task.title}</span>
      <button
        type="button"
        onClick={onClear}
        aria-label={t("boLienKetCongViec", { value: task.key ?? task.title })}
        className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

export function TaskPicker({ inputId, labelId, person, day, value, onChange }: TaskPickerProps) {
  const t = useTranslations("components.spaces.calendar.taskPicker");
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<PopoverPosition | null>(null);
  const debounced = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const { results: found, loading, error } = useTaskSearch(open && !value, debounced, person, day);
  // Subtask gom dưới việc cha; `results` = thứ tự phẳng các dòng chọn được (khớp thứ tự hiển thị).
  const groups = groupCalendarTasks(found);
  const results = selectableTasks(groups);
  const activeIndex = Math.min(active, Math.max(results.length - 1, 0));

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (rect) setPos({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  const pick = (task: CalendarTask) => {
    onChange(toLinkedTask(task));
    setQuery("");
    setOpen(false);
  };

  const clear = () => {
    onChange(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive(Math.min(Math.max(activeIndex + step, 0), Math.max(results.length - 1, 0)));
    } else if (e.key === "Enter" && open && results[activeIndex]) {
      e.preventDefault();
      pick(results[activeIndex]);
    } else if (e.key === "Escape" && open) {
      // preventDefault → popup ngoài không đóng theo (CalendarModal bỏ qua Esc đã xử lý).
      e.preventDefault();
      setOpen(false);
    }
  };

  if (value) return <SelectedTask labelId={labelId} task={value} onClear={clear} />;

  const optionId = (index: number) => `${listId}-opt-${index}`;
  const showList = open && pos !== null;
  const optionProps = (task: CalendarTask) => {
    const index = results.indexOf(task);
    return {
      task,
      id: optionId(index),
      active: index === activeIndex,
      onPick: () => pick(task),
      onHover: () => setActive(index),
    };
  };

  return (
    <>
      <div className="relative">
        <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[activeIndex] ? optionId(activeIndex) : undefined}
          autoComplete="off"
          value={query}
          placeholder={t("timViecTuanNayMa")}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className={`${INPUT_CLASS} pl-8`}
        />
      </div>
      {showList &&
        createPortal(
          <div
            style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width, zIndex: 9999 }}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.15)]"
            // Giữ focus ở ô nhập khi bấm vào danh sách (không blur → không đóng trước khi chọn).
            onMouseDown={(e) => e.preventDefault()}
          >
            <ul id={listId} role="listbox" aria-label={t("congViecGoiY")} className="max-h-72 overflow-y-auto py-1">
              {groups.map((group) =>
                group.kind === "task" ? (
                  <TaskOption key={group.task.id} {...optionProps(group.task)} />
                ) : (
                  <li key={`parent-${group.parent.id}`} role="presentation">
                    <div role="presentation" className="truncate px-3 pb-0.5 pt-2 text-[11px] font-medium text-slate-500">
                      {parentLabel(group.parent)}
                    </div>
                    <ul role="group" aria-label={t("subtaskCua", { value: parentLabel(group.parent) })}>
                      {group.subtasks.map((task) => (
                        <TaskOption key={task.id} nested {...optionProps(task)} />
                      ))}
                    </ul>
                  </li>
                ),
              )}
            </ul>
            {(loading || error || results.length === 0) && (
              <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-2 text-[12px] text-slate-500 first:border-t-0">
                {loading ? (
                  <>
                    <LoaderCircle size={13} aria-hidden className="animate-spin" /> {t("dangTim")}
                  </>
                ) : error ? (
                  <span className="text-red-600">{error}</span>
                ) : (
                  t("tuanNayKhongCoViec")
                )}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
