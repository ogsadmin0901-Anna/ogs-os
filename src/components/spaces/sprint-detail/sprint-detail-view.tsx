"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { SPRINT_STATUS_BADGE } from "@/lib/constants";
import { groupSprintItems, summarizeSprintGroups, type SprintDetail } from "@/lib/sprint-detail";
import { sprintStatusLabel } from "@/lib/sprint-history";
import { useSpaceCan } from "@/components/spaces/space-permissions-context";
import { SprintEditDialog } from "@/components/spaces/sprint-edit-dialog";
import { SprintItemTable, type SprintItemTableKind } from "@/components/spaces/sprint-detail/sprint-item-table";

// /spaces/[spaceId]/sprints/[sprintId] — thông tin + goal của sprint, nút sửa (sprint.manage), việc theo 3 nhóm.

/** "2026-10-20" → "20/10/2026". */
const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

function rangeLabel(start: string | null, end: string | null): string {
  if (start && end) return `${dmy(start)} – ${dmy(end)}`;
  if (start) return `Từ ${dmy(start)}`;
  return end ? `Đến ${dmy(end)}` : "Chưa đặt ngày";
}

function StatTile({ label, value, sub, dot }: { label: string; value: ReactNode; sub?: string; dot: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-1.5">
        <span className={`inline-block h-2 w-2 rounded-full ${dot}`} aria-hidden />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      </div>
      <p className="mt-1 text-[24px] font-semibold tabular-nums text-slate-900">{value}</p>
      {sub && <p className="text-[12px] text-slate-500">{sub}</p>}
    </div>
  );
}

function ItemSection({ id, title, hint, count, empty, children }: {
  id: SprintItemTableKind;
  title: string;
  hint?: string;
  count: number;
  empty: string;
  children: ReactNode;
}) {
  const headingId = `sprint-items-${id}`;
  return (
    <section aria-labelledby={headingId} className="space-y-2" data-sprint-group={id}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 id={headingId} className="text-[13px] font-semibold text-slate-800">
          {title} <span className="tabular-nums text-slate-500">({count})</span>
        </h2>
        {hint && <p className="text-[12px] text-slate-500">{hint}</p>}
      </div>
      {count === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-[13px] text-slate-500">{empty}</p>
      ) : (
        children
      )}
    </section>
  );
}

export function SprintDetailView({ sprint }: { sprint: SprintDetail }) {
  const router = useRouter();
  const can = useSpaceCan(sprint.spaceId);
  const [editing, setEditing] = useState(false);
  const groups = groupSprintItems(sprint.items, sprint.id);
  const summary = summarizeSprintGroups(groups);
  const isCompleted = sprint.status === "COMPLETED";

  return (
    <div className="max-w-6xl space-y-6 animate-fade-in motion-reduce:animate-none">
      <Link
        href={`/spaces/${sprint.spaceId}/sprints`}
        className="inline-flex items-center gap-1 text-[13px] text-slate-500 transition-colors hover:text-slate-700"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Sprints · {sprint.spaceName}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="min-w-0 text-[20px] font-bold tracking-tight text-slate-900 [overflow-wrap:anywhere]">{sprint.name}</h1>
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${SPRINT_STATUS_BADGE[sprint.status] ?? ""}`}>
              {sprintStatusLabel(sprint.status)}
            </span>
          </div>
          <p className="mt-1 text-[13px] tabular-nums text-slate-500">{rangeLabel(sprint.startDate, sprint.endDate)}</p>
        </div>
        {can("sprint.manage") && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
          >
            <Pencil size={14} aria-hidden />
            Sửa sprint
          </button>
        )}
      </header>

      {(sprint.goal || sprint.productGoals.length > 0) && (
        <section aria-labelledby="sprint-goal-heading" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h2 id="sprint-goal-heading" className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Goal</h2>
          {sprint.goal && (
            <p className="whitespace-pre-line text-[13px] leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{sprint.goal}</p>
          )}
          {sprint.productGoals.length > 0 && (
            <ul className="grid gap-2 md:grid-cols-2">
              {sprint.productGoals.map((g) => (
                <li key={g.productId} className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                  <p className="text-[12px] font-semibold text-slate-700">{g.productName}</p>
                  <p className="mt-0.5 whitespace-pre-line text-[13px] text-slate-700 [overflow-wrap:anywhere]">{g.goal}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Hoàn thành" dot="bg-green-500" value={`${summary.percent}%`} sub={`${summary.done}/${summary.scope} việc`} />
        <StatTile label="Points" dot="bg-blue-500" value={`${summary.points.done}/${summary.points.total}`} sub="xong / tổng" />
        <StatTile label="Chưa xong" dot="bg-amber-500" value={summary.open} sub="còn trong sprint" />
        <StatTile label="Đã chuyển đi" dot="bg-slate-400" value={summary.moved} sub="sang sprint khác / backlog" />
      </div>

      <ItemSection id="done" title="Đã hoàn thành" count={groups.done.length} empty="Chưa có việc nào hoàn thành trong sprint này.">
        <SprintItemTable spaceId={sprint.spaceId} items={groups.done} kind="done" />
      </ItemSection>

      <ItemSection
        id="open"
        title="Chưa xong"
        hint={isCompleted ? "Việc còn gắn với sprint đã đóng" : undefined}
        count={groups.open.length}
        empty="Không còn việc nào chưa xong."
      >
        <SprintItemTable spaceId={sprint.spaceId} items={groups.open} kind="open" />
      </ItemSection>

      {groups.moved.length > 0 && (
        <ItemSection
          id="moved"
          title="Đã chuyển đi"
          hint="Từng ở sprint này, đã sang sprint khác hoặc về backlog (ghi nhận từ 03/11/2026)"
          count={groups.moved.length}
          empty=""
        >
          <SprintItemTable spaceId={sprint.spaceId} items={groups.moved} kind="moved" />
        </ItemSection>
      )}

      {editing && (
        <SprintEditDialog
          sprint={sprint}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
