"use client";

import { useMemo, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Lock, Plus, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/components/i18n/use-format";
import { dayOfWeek, weekdayShort, type Ymd } from "@/lib/calendar-time";
import { formatLongDate, formatMonthTitle } from "@/lib/calendar-month";
import { STATUS_DOT, isClosedStatus } from "@/lib/work-item-status";
import { isOverdueEntry, monthGrid, type PlanRange } from "@/lib/my-work-plan-model";
import {
  CLIENT_KEY,
  carriedFrom,
  ddmm,
  entryTags,
  spaceColor,
  type EntryTag,
  type MyWorkSpaceRow,
  type PlanSpaceKey,
  type SpaceGroup,
} from "@/lib/my-work-space-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import type { WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { useIsAgentAssignee } from "@/components/work-kind/agent-ids-context";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { TaskTick } from "./my-task-tick";
import { myEntryRow } from "./my-tasks-mobile";
import { TaskRowMenu } from "@/components/task-row/task-list-row";
import { RolloverBadge } from "@/components/task-row/rollover-badge";
import { WaitingTags } from "@/components/work-waiting/waiting-tags";
import type { TaskRowItem } from "@/lib/task-row/task-row-model";
import { STATUS_LABEL, deadlineHint, deadlineText } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";

// OGS-187 — các khối mới của màn Việc của tôi theo Mockup V6.3 tab Công việc: lịch tháng nhỏ (T2 đầu tuần, chấm ngày có việc) · cột
// "Không gian công việc" (chấm màu, tên, số việc trong kỳ) · hàng chip Không gian (điện thoại) · ô "Tìm việc..." · nhãn trên dòng việc
// (FIN · Agent AI · Riêng tư · Quá hạn · trạng thái · ưu tiên) · thẻ nhóm theo Không gian (viền trái màu Không gian, đã xong/tổng, nút +) ·
// dòng việc gọn của chế độ Ngày. Luật: src/lib/my-work-space-model.ts + my-work-plan-model.ts.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

type Load = "ready" | "loading" | "error";

/** Tên hiện của 1 Không gian: khách → tên khách; nội bộ → nhãn Không gian (common.workWorkspace). */
export function useSpaceLabel(): (space: { key: PlanSpaceKey; workspace: WorkWorkspaceValue; customer: { name: string } | null }) => string {
  const tWs = useTranslations("common.workWorkspace");
  return (space) => (space.customer ? space.customer.name : tWs(space.key === CLIENT_KEY ? "client" : space.workspace));
}

/** Chấm màu Không gian (8px). */
export function SpaceDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden data-os-dot className={cn("inline-block h-2 w-2 shrink-0 rounded-full", className)} style={{ backgroundColor: color }} />;
}

// ---------- Lịch tháng nhỏ ----------

export function MiniMonthCalendar({
  month,
  today,
  selected,
  range,
  marked,
  load,
  onMonth,
  onPick,
}: {
  /** Ngày 1 của tháng đang xem. */
  month: Ymd;
  today: Ymd;
  /** Ngày đang chọn (ngày mốc của chế độ đang xem). */
  selected: Ymd;
  /** Kỳ đang xem (Ngày / Tuần / Tháng) — tô nhạt. */
  range: PlanRange;
  /** Ngày có ít nhất 1 việc (theo Không gian đang chọn). */
  marked: ReadonlySet<Ymd>;
  load: Load;
  onMonth: (step: -1 | 1) => void;
  onPick: (day: Ymd) => void;
}) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const locale = useAppLocale();
  const days = monthGrid(month);
  const monthKey = month.slice(0, 7);
  const navButton = `inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 ${FOCUS_RING}`;
  return (
    <section aria-label={t("lichNho")} className="rounded-xl border border-slate-200/70 bg-white p-3" data-mini-calendar>
      <header className="mb-2 flex items-center gap-1">
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800" aria-live="polite">
          {formatMonthTitle(month, locale)}
        </p>
        <button type="button" className={navButton} aria-label={t("thangTruoc")} title={t("thangTruoc")} onClick={() => onMonth(-1)} data-mini-prev>
          <ChevronLeft size={15} aria-hidden />
        </button>
        <button type="button" className={navButton} aria-label={t("thangSau")} title={t("thangSau")} onClick={() => onMonth(1)} data-mini-next>
          <ChevronRight size={15} aria-hidden />
        </button>
      </header>
      <div className="grid grid-cols-7 text-center" aria-hidden>
        {days.slice(0, 7).map((day) => (
          <span key={day} className="pb-1 text-[10px] font-semibold uppercase text-slate-400">
            {weekdayShort(dayOfWeek(day), locale)}
          </span>
        ))}
      </div>
      <div role="grid" aria-busy={load === "loading"} className="grid grid-cols-7 gap-y-0.5">
        {days.map((day) => {
          const inMonth = day.slice(0, 7) === monthKey;
          const isSelected = day === selected;
          const inRange = day >= range.start && day <= range.end;
          const isToday = day === today;
          const hasWork = marked.has(day);
          return (
            <button
              key={day}
              type="button"
              role="gridcell"
              data-mini-day={day}
              data-has-work={hasWork ? "true" : undefined}
              aria-selected={isSelected}
              aria-label={hasWork ? t("ngayCoViec", { date: formatLongDate(day, locale) }) : formatLongDate(day, locale)}
              onClick={() => onPick(day)}
              className={cn(
                "relative mx-auto flex h-8 w-8 flex-col items-center justify-center rounded-lg text-[12px] tabular-nums transition-colors",
                FOCUS_RING,
                isSelected
                  ? "bg-blue-600 font-semibold text-white"
                  : inRange
                    ? "bg-blue-50 hover:bg-blue-100"
                    : "hover:bg-slate-100",
                !isSelected && (isToday ? "font-semibold text-blue-700" : inMonth ? "text-slate-700" : "text-slate-300"),
              )}
            >
              {Number(day.slice(8, 10))}
              {hasWork && <span aria-hidden className={cn("absolute bottom-1 h-1 w-1 rounded-full", isSelected ? "bg-white" : "bg-blue-500")} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ---------- Cột "Không gian công việc" ----------

interface SpaceListProps {
  rows: readonly MyWorkSpaceRow[];
  /** Số việc trong kỳ của từng dòng (khoá Không gian → số). */
  countOf: (key: PlanSpaceKey) => number;
  total: number;
  selected: PlanSpaceKey | null;
  load: Load;
  onSelect: (key: PlanSpaceKey | null) => void;
}

function CountBadge({ value, load }: { value: number; load: Load }) {
  if (load === "loading") return <span aria-hidden className="inline-block h-3.5 w-5 animate-pulse rounded bg-slate-100" />;
  return <span className="shrink-0 text-[12px] tabular-nums text-slate-500">{load === "error" ? "—" : value}</span>;
}

export function SpaceList({ rows, countOf, total, selected, load, onSelect }: SpaceListProps) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const label = useSpaceLabel();
  const item = (key: PlanSpaceKey | null, name: string, color: string | null, count: number) => {
    const active = selected === key;
    return (
      <li key={key ?? "all"}>
        <button
          type="button"
          aria-pressed={active}
          data-space-row={key ?? "all"}
          onClick={() => onSelect(key)}
          title={name}
          className={cn(
            "flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors",
            FOCUS_RING,
            active ? "bg-blue-50 font-semibold text-blue-800" : "text-slate-700 hover:bg-slate-50",
          )}
        >
          {color ? <SpaceDot color={color} /> : <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-full border border-slate-400" />}
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <CountBadge value={count} load={load} />
        </button>
      </li>
    );
  };
  return (
    <section aria-label={t("khongGianCongViec")} className="rounded-xl border border-slate-200/70 bg-white p-2" data-space-list>
      <h2 className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("khongGianCongViec")}</h2>
      <ul className="space-y-0.5">
        {item(null, t("tatCaDuAn"), null, total)}
        {rows.map((row) => item(row.key, label(row), spaceColor(row.key, row.customer), countOf(row.key)))}
      </ul>
    </section>
  );
}

/** Điện thoại: Không gian thành hàng chip cuộn ngang, chip đang chọn màu xanh. */
export function SpaceChips({ rows, countOf, total, selected, load, onSelect }: SpaceListProps) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const label = useSpaceLabel();
  const chip = (key: PlanSpaceKey | null, name: string, color: string | null, count: number) => {
    const active = selected === key;
    return (
      <button
        key={key ?? "all"}
        type="button"
        aria-pressed={active}
        data-space-chip={key ?? "all"}
        onClick={() => onSelect(key)}
        className={cn(
          "inline-flex h-10 max-w-[220px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
          FOCUS_RING,
          active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700",
        )}
      >
        {color && <SpaceDot color={color} className={active ? "ring-1 ring-white" : undefined} />}
        <span className="min-w-0 truncate">{name}</span>
        {load === "ready" && <span className={cn("shrink-0 tabular-nums", active ? "text-white/80" : "text-slate-500")}>{count}</span>}
      </button>
    );
  };
  return (
    <div role="group" aria-label={t("khongGianCongViec")} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" data-space-chips>
      {chip(null, t("tatCaDuAn"), null, total)}
      {rows.map((row) => chip(row.key, label(row), spaceColor(row.key, row.customer), countOf(row.key)))}
    </div>
  );
}

// ---------- Ô tìm việc ----------

export function PlanSearch({ value, onChange, className }: { value: string; onChange: (value: string) => void; className?: string }) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  return (
    <div className={cn("relative", className)} data-plan-search>
      <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("timViec")}
        aria-label={t("timViecAria")}
        maxLength={100}
        className={`h-10 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-8 pr-9 text-[13px] [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none text-slate-800 placeholder:text-slate-400 min-[901px]:h-8 ${FOCUS_RING}`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t("xoaTuKhoa")}
          title={t("xoaTuKhoa")}
          className={`absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 min-[901px]:h-7 min-[901px]:w-7 ${FOCUS_RING}`}
        >
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

// ---------- Nhãn trên dòng việc ----------

const PRIORITY_DOT: Record<"P0" | "P1" | "P2", string> = { P0: "bg-red-500", P1: "bg-orange-500", P2: "bg-slate-400" };
const TAG = "inline-flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 text-[11px] font-medium leading-none";

function Tag({ tag }: { tag: EntryTag }) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  switch (tag.kind) {
    case "fin":
      return <span data-tag="fin" className={cn(TAG, "border-amber-300 font-semibold text-amber-700")}>{t("tagFin")}</span>;
    case "agent":
      return (
        <span data-tag="agent" className={cn(TAG, "border-slate-200 text-slate-600")}>
          <span aria-hidden className="h-2 w-2 rounded-full bg-violet-500" />
          {t("tagAgent")}
        </span>
      );
    case "private":
      return (
        <span data-tag="private" className={cn(TAG, "border-slate-200 text-slate-600")}>
          <Lock size={11} aria-hidden />
          {t("tagPrivate")}
        </span>
      );
    case "created":
      return (
        <span data-tag="created" className={cn(TAG, "border-sky-200 text-sky-700")}>
          {t("tagCreatedByMe")}
        </span>
      );
    case "overdue":
      return (
        <span data-tag="overdue" className={cn(TAG, "border-red-200 font-semibold text-red-600")}>
          <span aria-hidden className="h-2 w-2 rounded-full bg-red-500" />
          {t("tagOverdue")}
        </span>
      );
    case "status":
      return (
        <span data-tag="status" className={cn(TAG, "border-slate-200 text-slate-600")}>
          <span aria-hidden className={cn("h-2 w-2 rounded-full", STATUS_DOT[tag.status])} />
          {STATUS_LABEL(tFormat)[tag.status]}
        </span>
      );
    case "priority":
      return (
        <span data-tag="priority" className={cn(TAG, "border-slate-200 font-semibold text-slate-700")}>
          <span aria-hidden className={cn("h-2 w-2 rounded-full", PRIORITY_DOT[tag.level])} />
          {tag.level}
        </span>
      );
  }
}

/** Nhãn của 1 việc theo thứ tự FIN · Agent AI · Riêng tư · Mình tạo · Quá hạn · trạng thái · ưu tiên. */
export function EntryTagList({ entry, now, className }: { entry: MyWorkEntry; now: Date; className?: string }) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const isAgent = useIsAgentAssignee(entry.assignee?.id);
  const tags = entryTags(
    { ...entry, isPrivate: entry.kind === "item" ? entry.isPrivate : false, createdByMe: entry.kind === "item" ? entry.createdByMe : false },
    { isAgent, overdue: isOverdueEntry(entry, now) },
  );
  if (tags.length === 0) return null;
  return (
    <span role="list" aria-label={t("nhanViec")} className={cn("flex flex-wrap items-center gap-1", className)} data-entry-tags>
      {tags.map((tag, i) => (
        <span role="listitem" key={`${tag.kind}-${i}`} className="contents">
          <Tag tag={tag} />
        </span>
      ))}
    </span>
  );
}

/** Dòng phụ "Chuyển tiếp từ dd/mm" (việc quá hạn chưa xong ở Ngày của hôm nay — hạn gốc giữ nguyên). */
export function CarriedNote({ entry, shownDay, today }: { entry: MyWorkEntry; shownDay: Ymd; today: Ymd }) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const from = carriedFrom(entry, shownDay, today);
  if (!from) return null;
  return (
    <span className="font-medium text-amber-700" data-carried-from={from}>
      {t("chuyenTiepTu", { date: ddmm(from) })}
    </span>
  );
}

// ---------- Thẻ nhóm theo Không gian ----------

export function SpaceGroupCard({
  group,
  onCreate,
  children,
}: {
  group: SpaceGroup<MyWorkEntry>;
  onCreate: (group: SpaceGroup<MyWorkEntry>) => void;
  children: ReactNode;
}) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const label = useSpaceLabel();
  const name = label(group);
  const color = spaceColor(group.key, group.customer);
  return (
    <section
      aria-label={name}
      data-space-group={group.key}
      className="overflow-hidden rounded-xl border border-l-4 border-slate-200 bg-white"
      style={{ borderLeftColor: color }}
    >
      <header className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
        <SpaceDot color={color} />
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800" title={name}>
          {name}
        </h3>
        <span className="shrink-0 text-[12px] tabular-nums text-slate-500" title={t("daXongTong", { done: group.done, total: group.total })} data-group-progress>
          {group.done}/{group.total}
        </span>
        <button
          type="button"
          onClick={() => onCreate(group)}
          aria-label={t("taoViecO", { name })}
          title={t("taoViecO", { name })}
          aria-haspopup="dialog"
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 ${FOCUS_RING}`}
          data-group-create
        >
          <Plus size={15} aria-hidden />
        </button>
      </header>
      {group.entries.length === 0 ? <p className="px-3 py-3 text-[13px] text-slate-500">{t("chuaCoViecTrongKy")}</p> : children}
    </section>
  );
}

// ---------- Dòng việc gọn (chế độ Ngày, máy tính) ----------

/** Thao tác menu ⋯ của dòng việc (OGS-189 → OGS-306: Sửa = tấm sửa nhanh · Lưu trữ / Bỏ lưu trữ · Xoá theo quyền). */
export interface PlanRowActions {
  onEdit: (entry: MyWorkEntry) => void;
  onArchive: (entry: MyWorkEntry, archived: boolean) => void;
  onDelete: (entry: MyWorkEntry) => void;
}

/** Menu ⋯ của 1 việc — cùng menu với dòng việc dùng chung (TaskRowMenu). */
function PlanRowMenu({ entry, actions }: { entry: MyWorkEntry; actions: PlanRowActions }) {
  const controls = useMemo(
    () => ({
      onEdit: () => actions.onEdit(entry),
      onArchive: (_row: TaskRowItem, archived: boolean) => actions.onArchive(entry, archived),
      onDelete: () => actions.onDelete(entry),
    }),
    [actions, entry],
  );
  return <TaskRowMenu row={myEntryRow(entry)} controls={controls} className="-my-1" />;
}

function PlanTaskRow({
  entry,
  today,
  now,
  shownDay,
  showAssignee,
  showBrand = false,
  showCustomer = false,
  showSpace = false,
  active,
  onOpen,
  complete,
  actions,
  formatDay,
}: {
  entry: MyWorkEntry;
  today: Ymd;
  now: Date;
  shownDay: Ymd;
  showAssignee: boolean;
  showBrand?: boolean;
  showCustomer?: boolean;
  showSpace?: boolean;
  active: boolean;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  actions?: PlanRowActions;
  formatDay?: (day: Ymd) => string;
}) {
  const t = useTranslations("components.myTasks.myWorkSpaces");
  const tTable = useTranslations("components.myTasks.myTasksTable");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const overdue = isOverdueEntry(entry, now);
  const closed = isClosedStatus(entry.status);
  const context: string[] = [];
  // OGS-307: khối Client của tab Tất cả gộp mọi khách → dòng việc ghi tên khách.
  if (showCustomer && entry.customer) context.push(entry.customer.name);
  // OGS-307: khối FIN / People / OS gộp nhiều space (vd việc OS cũ ở space dự án khác) → dòng việc ghi tên space.
  if (showSpace && entry.space?.name) context.push(entry.space.name);
  if (entry.kind === "subtask") context.push(tTable("subtaskThuoc", { title: entry.parent.title }));
  if (showAssignee) context.push(entry.assignee ? tTable("giaoCho", { name: entry.assignee.name }) : tTable("chuaGiao"));
  // OGS-309: nhóm theo Brand/Client — khách là tên khối, dòng việc ghi Nhãn hàng.
  if (showBrand && entry.brand) context.push(t("nhanHang", { name: entry.brand.name }));
  if (entry.project) context.push(entry.project.name);
  const carried = carriedFrom(entry, shownDay, today);
  return (
    <li
      data-my-task={entry.kind}
      data-task-id={entry.id}
      className={cn("flex items-start gap-2.5 px-3 py-2.5 transition-colors hover:bg-slate-50", active && "bg-blue-50/60")}
    >
      {/* OGS-189: ô tick thay nút Hoàn thành 1 chạm (OGS-136). */}
      <span className="flex h-5 shrink-0 items-center">
        <TaskTick entry={entry} handlers={complete?.(entry)} />
      </span>
      <span className="mt-0.5 flex h-4 shrink-0 items-center">
        <CalendarItemIcon kind={entry.kind} type={entry.kind === "item" ? entry.type : null} size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" onClick={() => onOpen(entry)} aria-haspopup="dialog" className={`min-w-0 max-w-full rounded text-left ${FOCUS_RING}`}>
            <span className={cn("break-words text-[13px] font-medium leading-snug", closed ? "text-slate-500 line-through decoration-slate-300" : "text-slate-800")}>
              {entry.title}
            </span>
          </button>
          <EntryTagList entry={entry} now={now} />
          {/* OGS-312: Ngày làm đã tự dời N lần. */}
          <RolloverBadge count={entry.rolloverCount} />
          {/* OGS-311: "Follow-up" + "Chờ: tên · dd/mm" (quá ngày follow-up → màu cảnh báo). */}
          <WaitingTags waiting={entry.waiting} status={entry.status} today={today} />
        </div>
        {(carried || context.length > 0) && (
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-slate-500">
            {carried && <CarriedNote entry={entry} shownDay={shownDay} today={today} />}
            {context.length > 0 && <span className="min-w-0 truncate">{context.join(" · ")}</span>}
          </p>
        )}
      </div>
      <span
        className={cn("mt-0.5 shrink-0 whitespace-nowrap text-[12px] tabular-nums", overdue ? "font-semibold text-red-600" : entry.deadline ? "text-slate-600" : "text-slate-400")}
        title={deadlineHint(tFormat, entry, today, locale)}
        data-my-task-deadline
      >
        {entry.deadline
          ? formatDay
            ? [formatDay(entry.deadline), entry.deadlineTime].filter(Boolean).join(" ")
            : deadlineText(tFormat, entry.deadline, today, locale, entry.deadlineTime)
          : t("chuaCoHan")}
      </span>
      {actions && <PlanRowMenu entry={entry} actions={actions} />}
    </li>
  );
}

export function PlanTaskList({
  entries,
  today,
  now,
  shownDay,
  showAssignee,
  showBrand,
  showCustomer,
  showSpace,
  activeKey,
  onOpen,
  complete,
  actions,
  formatDay,
}: {
  entries: readonly MyWorkEntry[];
  today: Ymd;
  now: Date;
  shownDay: Ymd;
  showAssignee: boolean;
  /** OGS-309: ghi tên Nhãn hàng trên dòng (nhóm theo Brand/Client). */
  showBrand?: boolean;
  /** OGS-307: ghi tên khách trên dòng (khối Client của tab Tất cả). */
  showCustomer?: boolean;
  /** OGS-307: ghi tên space trên dòng (khối FIN / People / OS của tab Tất cả). */
  showSpace?: boolean;
  activeKey: string | null;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** OGS-189 → OGS-306: nút ⋯ → menu Sửa (tấm sửa nhanh) / Lưu trữ / Xoá. */
  actions?: PlanRowActions;
  /** OGS-229: hạn ghi theo ngày tuyệt đối của màn gọi (vd Lịch "1/12/2026") thay "Hôm nay" / "14/10". */
  formatDay?: (day: Ymd) => string;
}) {
  const t = useTranslations("components.myTasks.myTasksTable");
  return (
    <ul aria-label={t("danhSachViec")} className="divide-y divide-slate-100">
      {entries.map((entry) => (
        <PlanTaskRow
          key={entryKey(entry)}
          entry={entry}
          today={today}
          now={now}
          shownDay={shownDay}
          showAssignee={showAssignee}
          showBrand={showBrand}
          showCustomer={showCustomer}
          showSpace={showSpace}
          active={activeKey === entryKey(entry)}
          onOpen={onOpen}
          complete={complete}
          actions={actions}
          formatDay={formatDay}
        />
      ))}
    </ul>
  );
}
