"use client";

import { useEffect, useState, type DragEvent as ReactDragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, PanelRightClose, RotateCw, Search, TriangleAlert } from "lucide-react";
import { searchCalendarTasks } from "@/actions/time-blocks";
import type { Ymd } from "@/lib/calendar-time";
import { CustomSelect } from "@/components/custom-select";
import type { CalendarSpaceOption, CalendarTask, CalendarTaskRef } from "@/lib/time-block-types";
import { CALENDAR_TASK_LIMIT_MAX } from "@/lib/validations/time-block";
import { isUnscheduled } from "@/lib/calendar-unscheduled";
import { TASK_DRAG_MIME, errorMessage } from "./calendar-constants";
import { useDebouncedValue } from "./calendar-hooks";
import { CalendarTaskList } from "./calendar-task-list";
import type { CompleteTaskChange } from "@/components/complete-task/use-complete-task";
import { useUnscheduled } from "./calendar-unscheduled";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Panel "Việc cần làm": việc chưa xong ở MỌI space (không gồm CRM) — "Của tôi" (giao cho tôi — PIC, không tính người tạo) hoặc
// "Tất cả backlog", lọc được theo 1 space — SUBTASK trước, gom dưới việc cha
// (calendar-task-list) — kéo 1 dòng vào lưới để xếp lịch, hoặc bấm "Xếp lịch" (đường bàn phím) để mở form tạo đã điền sẵn;
// bấm dòng → popup chi tiết việc (Est · Đã làm · Còn, checklist, trạng thái).
// ≥ lg: cột phải trong khung lịch · < lg: tấm trượt bên phải (portal, không chặn lưới → vẫn kéo thả được).

const SEARCH_DEBOUNCE_MS = 250;
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

type TaskScope = "mine" | "all";

const SCOPE_LABEL = (t: Translate): Record<TaskScope, { label: string; title: string }> => ({
  mine: { label: t("cuaToi"), title: t("viecGiaoChoToiToi") },
  all: { label: t("tatCaBacklog"), title: t("moiViecChuaXongTrong") },
});
/** Giá trị "mọi space" của ô chọn space. */
const ALL_SPACES = "all";

interface CalendarTasksPanelProps {
  id: string;
  /** Lịch đang xem — "Của tôi" = việc của người này; việc của người khác hiện dòng "Giao: …". */
  person: string;
  /** Space lọc được (không gồm CRM). */
  spaces: readonly CalendarSpaceOption[];
  /** null = được xếp lịch; có lý do → chỉ xem (không kéo, "Xếp lịch" bị khoá). */
  scheduleDisabledReason: string | null;
  today: Ymd;
  /** Đổi giá trị → tải lại (sau khi tạo / sửa / xoá block: "Đã xếp" thay đổi). */
  refreshKey: number;
  /** Cột trong khung lịch (≥ lg) hay tấm trượt nổi (< lg). */
  docked: boolean;
  onClose: () => void;
  onSchedule: (task: CalendarTask) => void;
  onTaskDragStart: (task: CalendarTask) => void;
  onTaskDragEnd: () => void;
  /** Bấm 1 dòng việc → popup chi tiết (tiến độ, checklist, thời gian). */
  onOpenTask: (ref: CalendarTaskRef, title: string) => void;
  /** Ô tick Hoàn thành trên dòng việc (OGS-136) vừa đổi trạng thái. */
  onCompleteChange?: (change: CompleteTaskChange) => void;
  /** Chỉ hiện việc của tuần chưa xếp lịch (bộ đếm trên thanh công cụ bật sẵn). */
  unscheduledOnly: boolean;
  onUnscheduledOnlyChange: (on: boolean) => void;
}

/** Khoá ổn định của bộ lọc "Chưa xếp lịch" ("item:a,subtask:b" đã sắp) — "" = không lọc. */
function focusOf(focusKey: string): { itemIds: string[]; subtaskIds: string[] } | null {
  if (!focusKey) return null;
  const keys = focusKey.split(",").filter(Boolean);
  const idsOf = (kind: string) => keys.filter((key) => key.startsWith(`${kind}:`)).map((key) => key.slice(kind.length + 1));
  return { itemIds: idsOf("item"), subtaskIds: idsOf("subtask") };
}

function useCalendarTasks(
  person: string,
  scope: TaskScope,
  spaceId: string | null,
  query: string,
  refreshKey: number,
  retryKey: number,
  /** Lọc "Chưa xếp lịch": tải đúng các việc đó (không bị cắt bởi giới hạn số dòng của danh sách đầy đủ). */
  focusKey: string,
) {
  const t = useTranslations("components.spaces.calendar.calendarTasksPanel");
  const [tasks, setTasks] = useState<CalendarTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    searchCalendarTasks({ person, scope, spaceId, query: query || undefined, focus: focusOf(focusKey), limit: CALENDAR_TASK_LIMIT_MAX })
      .then((result) => {
        if (cancelled) return;
        setTasks(result);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err, t("khongTaiDuocDanhSach")));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [person, scope, spaceId, query, refreshKey, retryKey, focusKey, t]);
  return { tasks, loading, error };
}

/** < lg: tấm nổi bên phải, không có nền mờ (lưới vẫn nhận thả việc). Portal → không bị khung cha cắt / lệch. */
function FloatingSheet({ children }: { children: ReactNode }) {
  return createPortal(
    <div className="fixed inset-y-0 right-0 z-[55] flex w-[320px] max-w-[92vw] flex-col border-l border-slate-200 bg-white shadow-2xl">
      {children}
    </div>,
    document.body,
  );
}

export function CalendarTasksPanel({
  id,
  person,
  spaces,
  scheduleDisabledReason,
  today,
  refreshKey,
  docked,
  onClose,
  onSchedule,
  onTaskDragStart,
  onTaskDragEnd,
  onOpenTask,
  onCompleteChange,
  unscheduledOnly,
  onUnscheduledOnlyChange,
}: CalendarTasksPanelProps) {
  const t = useTranslations("components.spaces.calendar.calendarTasksPanel");
  const unscheduled = useUnscheduled();
  const unscheduledCount = unscheduled.unscheduled.size;
  const [query, setQuery] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const debounced = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const [scope, setScope] = useState<TaskScope>("mine");
  const [spaceId, setSpaceId] = useState<string>(ALL_SPACES);
  // Đơn vị chưa xếp đổi (vừa kéo 1 việc xuống lưới) → tải lại danh sách lọc; giữa chừng vẫn lọc tại chỗ bên dưới.
  const focusKey = unscheduledOnly ? ["", ...[...unscheduled.unscheduled].sort()].join(",") : "";
  const { tasks, loading, error } = useCalendarTasks(
    person,
    scope,
    spaceId === ALL_SPACES ? null : spaceId,
    debounced,
    refreshKey,
    retryKey,
    focusKey,
  );
  // Lọc "Chưa xếp lịch": dòng thuộc việc của tuần chưa có khối (subtask của việc cha chưa xếp → giữ, kéo nó là xếp việc cha).
  const shownTasks = unscheduledOnly
    ? tasks.filter((task) => isUnscheduled(unscheduled, { kind: task.kind, id: task.id, parentId: task.parent?.id }))
    : tasks;
  const spaceOptions = [
    { value: ALL_SPACES, label: t("moiSpace") },
    ...spaces.map((space) => ({ value: space.id, label: space.name })),
  ];

  const startDrag = (task: CalendarTask) => (e: ReactDragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData(TASK_DRAG_MIME, task.id);
    e.dataTransfer.setData("text/plain", task.key ? `${task.key} ${task.title}` : task.title);
    e.dataTransfer.effectAllowed = "copy";
    onTaskDragStart(task);
  };

  const panel = (
    <aside
      id={id}
      aria-label={t("viecCanLam")}
      className={`flex min-h-0 flex-col bg-white ${docked ? "w-72 shrink-0 border-l border-slate-200" : "h-full"}`}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5">
          <h2 className="text-[13px] font-semibold text-slate-800">{t("viecCanLam")}</h2>
          {!loading && !error && (
            <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold tabular-nums text-slate-600">{shownTasks.length}</span>
          )}
          {loading && <LoaderCircle size={13} aria-label={t("dangTai")} className="animate-spin text-slate-500" />}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("anDanhSachViec")}
            className={`ml-auto rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 ${FOCUS_RING}`}
          >
            <PanelRightClose size={16} aria-hidden />
          </button>
        </div>
        <div className="space-y-1.5 px-3 pb-2 pt-2.5">
          <div role="group" aria-label={t("phamViViec")} className="grid grid-cols-2 gap-0.5 rounded-lg bg-slate-100 p-0.5">
            {(["mine", "all"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setScope(value)}
                aria-pressed={scope === value}
                title={SCOPE_LABEL(t)[value].title}
                className={`truncate rounded-md px-2 py-1 text-[12px] font-medium transition-colors ${FOCUS_RING} ${
                  scope === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {SCOPE_LABEL(t)[value].label}
              </button>
            ))}
          </div>
          {(unscheduledCount > 0 || unscheduledOnly) && (
            <button
              type="button"
              data-unscheduled-filter
              onClick={() => onUnscheduledOnlyChange(!unscheduledOnly)}
              aria-pressed={unscheduledOnly}
              title={t("viecCuaTuanDangXem")}
              className={`flex w-full items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[12px] font-medium transition-colors ${FOCUS_RING} ${
                unscheduledOnly ? "border-amber-400 bg-amber-100 text-amber-900" : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
              }`}
            >
              <TriangleAlert size={13} aria-hidden className="shrink-0 text-amber-600" />
              <span className="min-w-0 flex-1 truncate">{t("chuaXepLichTuanNay")}</span>
              <span className="shrink-0 rounded-full bg-white/70 px-1.5 text-[11px] font-semibold tabular-nums">{unscheduledCount}</span>
            </button>
          )}
          {spaces.length > 1 && (
            <CustomSelect
              aria-label={t("locTheoSpace")}
              size="sm"
              value={spaceId}
              onChange={setSpaceId}
              options={spaceOptions}
            />
          )}
          <div className="relative">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t("timViecCanLam")}
              placeholder={t("timTheoMaHoacTen")}
              className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>
          <p className="text-[12px] text-slate-500">
            {scheduleDisabledReason ?? t("keoViecVaoLuoiDe")}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setRetryKey((k) => k + 1)}
                className={`mt-1.5 inline-flex items-center gap-1 rounded font-semibold text-red-700 hover:underline ${FOCUS_RING}`}
              >
                <RotateCw size={12} aria-hidden /> {t("thuLai")}
              </button>
            </div>
          ) : !loading && shownTasks.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-[12px] text-slate-500">
              {unscheduledOnly
                ? unscheduledCount === 0
                  ? t("daXepLichDuMoi")
                  : t("khongCoViecChuaXep")
                : debounced
                ? t("khongCoViecNaoKhop")
                : scope === "mine"
                  ? t("khongConViecNaoChua")
                  : t("backlogKhongConViecNao")}
            </p>
          ) : (
            <ul className={`space-y-2 transition-opacity ${loading ? "opacity-60" : ""}`}>
              <CalendarTaskList
                tasks={shownTasks}
                today={today}
                meId={person}
                disabledReason={scheduleDisabledReason}
                onSchedule={onSchedule}
                onDragStart={startDrag}
                onDragEnd={onTaskDragEnd}
                onOpen={onOpenTask}
                onCompleteChange={onCompleteChange}
              />
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
  return docked ? panel : <FloatingSheet>{panel}</FloatingSheet>;
}
