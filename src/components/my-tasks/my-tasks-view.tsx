"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarDays, CheckCircle2 } from "lucide-react";
import { formatHm } from "@/lib/calendar-task-metrics";
import { MY_WORK_OPEN_CAP, type MyWorkData, type MyWorkEntry, type MyWorkGrouping } from "@/lib/my-work-types";
import { useNowMinute } from "@/components/spaces/calendar/calendar-hooks";
import type { TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { buildSections, myWorkStats, type MyWorkSection, type SectionTone } from "./my-work-groups";
import { STATUS_LABEL } from "./my-work-format";
import { MyTaskDrawer } from "./my-task-drawer";
import { MyTaskRow, type MyTaskRowContext } from "./my-task-row";
import { MyTasksHeader } from "./my-tasks-header";
import { RecentlyCompleted } from "./recently-completed";

// Tab "My Tasks" của Calendar (?view=tasks, client): đầu tab + số liệu, nhóm Theo hạn / Theo space (?group=, ghi bằng replaceState — không
// tải lại dữ liệu), danh sách việc + subtask, drawer chi tiết (Calendar), vừa hoàn thành. Dữ liệu: src/lib/my-work.ts.

const SECTION_DOT: Record<SectionTone, string> = {
  danger: "bg-red-500",
  warning: "bg-amber-500",
  info: "bg-blue-500",
  neutral: "bg-slate-400",
  muted: "bg-slate-300",
};

const SECTION_LABEL: Record<SectionTone, string> = {
  danger: "text-red-700",
  warning: "text-amber-800",
  info: "text-slate-800",
  neutral: "text-slate-800",
  muted: "text-slate-700",
};

/**
 * Ghi ?group= mà không tải lại dữ liệu. state = null: Next tự chép state nội bộ + cập nhật URL của router (truyền
 * history.state — có cờ __NA — thì Next coi là lệnh của chính nó, router giữ URL cũ và router.refresh() ghi đè lại).
 */
function writeGroupingToUrl(grouping: MyWorkGrouping) {
  const url = new URL(window.location.href);
  if (grouping === "deadline") url.searchParams.delete("group");
  else url.searchParams.set("group", grouping);
  window.history.replaceState(null, "", url);
}

function SectionHeader({ section }: { section: MyWorkSection }) {
  const headingId = `my-tasks-${section.id}`;
  return (
    <div className="flex min-w-0 items-center gap-2 px-1 pb-2">
      {section.space ? (
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">{section.space.key}</span>
      ) : (
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${SECTION_DOT[section.tone]}`} />
      )}
      <h2 id={headingId} className={`truncate text-[13px] font-semibold ${SECTION_LABEL[section.tone]}`}>
        {section.label}
      </h2>
      <span className="shrink-0 rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold tabular-nums text-slate-600">{section.count}</span>
      <span className="ml-auto flex shrink-0 items-center gap-3 text-[12px] text-slate-500">
        {section.remainingMinutes > 0 && <span className="hidden tabular-nums sm:inline">Còn {formatHm(section.remainingMinutes)} theo ước lượng</span>}
        {section.space && (
          <Link
            href={`/spaces/${section.space.id}/calendar`}
            className="inline-flex items-center gap-1 rounded font-medium text-slate-600 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <CalendarDays size={13} aria-hidden />
            Calendar
          </Link>
        )}
      </span>
    </div>
  );
}

function Section({ section, context }: { section: MyWorkSection; context: MyTaskRowContext }) {
  return (
    <section aria-labelledby={`my-tasks-${section.id}`} data-my-section={section.id}>
      <SectionHeader section={section} />
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(15,23,42,0.04)]">
        {section.rows.map((row) => (
          <MyTaskRow key={`${row.entry.kind}-${row.entry.id}`} entry={row.entry} childrenRows={row.children} context={context} />
        ))}
      </ul>
    </section>
  );
}

function EmptyState({ hasDone }: { hasDone: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 ring-1 ring-emerald-100">
        <CheckCircle2 size={22} aria-hidden className="text-emerald-600" />
      </span>
      <p className="mt-3 text-[15px] font-semibold text-slate-900">Không còn việc nào đang mở</p>
      <p className="mt-1 max-w-sm text-[13px] text-slate-500">
        Việc và subtask được giao cho bạn ở các space sẽ hiện ở đây, kèm thời gian đã xếp trên Calendar.
        {hasDone ? " Xem lại những việc vừa xong bên dưới." : ""}
      </p>
    </div>
  );
}

interface MyTasksViewProps {
  data: MyWorkData;
  meId: string;
  initialGrouping: MyWorkGrouping;
}

export function MyTasksView({ data, meId, initialGrouping }: MyTasksViewProps) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [grouping, setGrouping] = useState<MyWorkGrouping>(initialGrouping);
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  const liveNow = useNowMinute();
  const now = liveNow ?? Date.parse(data.loadedAt);

  const stats = useMemo(() => myWorkStats(data.entries, data.today), [data.entries, data.today]);
  const sections = useMemo(() => buildSections(data.entries, grouping, data.today), [data.entries, grouping, data.today]);

  const changeGrouping = useCallback((next: MyWorkGrouping) => {
    setGrouping(next);
    writeGroupingToUrl(next);
  }, []);

  const closeDrawer = useCallback(() => setOpened(null), []);

  const onChanged = useCallback(
    (entry: MyWorkEntry, change: TaskStatusChange) => {
      if (change.task.kind === entry.kind && change.task.id === entry.id) {
        toast.success(`${entry.key ?? entry.title}: ${STATUS_LABEL[change.status]}`);
      }
      startRefresh(() => router.refresh());
    },
    [router],
  );

  const context: MyTaskRowContext = {
    today: data.today,
    now,
    meId,
    showSpace: grouping === "deadline",
    onOpen: setOpened,
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <MyTasksHeader
        today={data.today}
        weekStart={data.weekStart}
        stats={stats}
        weekSpentMinutes={data.weekSpentMinutes}
        grouping={grouping}
        onGroupingChange={changeGrouping}
      />

      {sections.length === 0 ? (
        <EmptyState hasDone={data.recentlyDone.length > 0} />
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <Section key={section.id} section={section} context={context} />
          ))}
        </div>
      )}

      {data.capped && (
        <p role="note" className="text-[12px] text-slate-500">
          Bạn có rất nhiều việc đang mở — chỉ hiện {MY_WORK_OPEN_CAP} việc và {MY_WORK_OPEN_CAP} subtask có hạn sớm nhất.
        </p>
      )}

      {data.recentlyDone.length > 0 && <RecentlyCompleted tasks={data.recentlyDone} />}

      <MyTaskDrawer entry={opened} today={data.today} onClose={closeDrawer} onChanged={onChanged} />
    </div>
  );
}
