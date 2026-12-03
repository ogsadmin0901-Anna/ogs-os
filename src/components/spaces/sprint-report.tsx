"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WORK_ITEM_STATUS_BADGE, PRIORITY_BADGE } from "@/lib/constants";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface Story {
  id: string; title: string; status: string; priority: string; points: number;
  taskNumber: number | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
}

interface SprintData {
  id: string; name: string; status: string; goal: string | null;
  startDate: Date | string | null; endDate: Date | string | null;
  workItems: Story[];
}

const PRIORITY_LEFT_BORDER: Record<string, string> = {
  HIGH: "border-l-red-400",
  MEDIUM: "border-l-amber-400",
  LOW: "border-l-slate-300",
  URGENT: "border-l-rose-600",
};

function initialsColor(name: string) {
  const colors = [
    "bg-blue-500", "bg-green-500", "bg-amber-500", "bg-purple-500",
    "bg-pink-500", "bg-teal-500", "bg-indigo-500", "bg-rose-500",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

export function SprintReport({ sprint, spaceKey }: { sprint: SprintData; spaceKey: string }) {
  const stories = sprint.workItems;
  const totalStories = stories.length;
  const doneStories = stories.filter((s) => s.status === "DONE");
  const inProgressStories = stories.filter((s) => s.status === "IN_PROGRESS");
  const todoStories = stories.filter((s) => s.status === "TODO");

  const totalPoints = stories.reduce((s, st) => s + st.points, 0);
  const donePoints = doneStories.reduce((s, st) => s + st.points, 0);
  const completionRate = totalStories > 0 ? Math.round((doneStories.length / totalStories) * 100) : 0;
  const pointsRate = totalPoints > 0 ? Math.round((donePoints / totalPoints) * 100) : 0;

  // Scope change: stories added after sprint start (simplified — count stories with status TODO that have 0 points)
  const highStories = stories.filter((s) => s.priority === "HIGH");
  const mediumStories = stories.filter((s) => s.priority === "MEDIUM");
  const lowStories = stories.filter((s) => s.priority === "LOW");

  // Per-person breakdown
  const assigneeMap = new Map<string, { name: string; avatarUrl: string | null; done: number; inProgress: number; todo: number; points: number; donePoints: number }>();
  for (const s of stories) {
    const key = s.assignee?.id ?? "unassigned";
    const name = s.assignee?.name ?? "Unassigned";
    const curr = assigneeMap.get(key) ?? { name, avatarUrl: s.assignee?.avatarUrl ?? null, done: 0, inProgress: 0, todo: 0, points: 0, donePoints: 0 };
    curr.points += s.points;
    if (s.status === "DONE") { curr.done++; curr.donePoints += s.points; }
    else if (s.status === "IN_PROGRESS") curr.inProgress++;
    else curr.todo++;
    assigneeMap.set(key, curr);
  }

  function fmtDate(d: Date | string | null) {
    if (!d) return "—";
    const date = new Date(d);
    return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
  }

  const doneWidth = totalStories > 0 ? (doneStories.length / totalStories) * 100 : 0;
  const ipWidth = totalStories > 0 ? (inProgressStories.length / totalStories) * 100 : 0;
  const todoWidth = totalStories > 0 ? (todoStories.length / totalStories) * 100 : 0;

  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-4">
        <CardTitle className="text-[15px] font-bold text-slate-900 tracking-tight">Sprint Report — {sprint.name}</CardTitle>
        <div className="flex items-center gap-2 mt-0.5">
          {/* Calendar icon */}
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="text-slate-300">
            <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
            <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
          <p className="text-[12px] text-slate-400">{fmtDate(sprint.startDate)} → {fmtDate(sprint.endDate)}</p>
        </div>
        {sprint.goal && (
          <div className="mt-2 rounded-md bg-slate-50 border border-slate-100 px-3 py-2">
            <p className="whitespace-pre-line text-[12px] text-slate-600 leading-relaxed [overflow-wrap:anywhere]">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mr-1.5">Goal</span>
              {sprint.goal}
            </p>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Summary stats — flat white tiles (đồng bộ metric-cards) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* Completion */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-slate-400" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Completion</span>
            </div>
            <p className="mt-1 text-[26px] font-semibold tabular-nums text-slate-900">{completionRate}%</p>
          </div>
          {/* Stories Done */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-green-500" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Stories Done</span>
            </div>
            <p className="mt-1 text-[26px] font-semibold tabular-nums text-green-600">{doneStories.length}<span className="text-[15px] font-normal text-slate-400">/{totalStories}</span></p>
          </div>
          {/* Points */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-blue-500" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Points ({pointsRate}%)</span>
            </div>
            <p className="mt-1 text-[26px] font-semibold tabular-nums text-blue-600">{donePoints}<span className="text-[15px] font-normal text-slate-400">/{totalPoints}</span></p>
          </div>
          {/* Incomplete */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-amber-500" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Incomplete</span>
            </div>
            <p className="mt-1 text-[26px] font-semibold tabular-nums text-amber-600">{todoStories.length + inProgressStories.length}</p>
          </div>
        </div>

        {/* Progress bar */}
        <div className="rounded-xl bg-slate-50/70 border border-slate-100 p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] font-semibold text-slate-600">Stories Progress</span>
            <span className="text-[12px] font-bold text-slate-700">{doneStories.length} of {totalStories}</span>
          </div>
          <div className="relative flex h-5 rounded-full overflow-hidden bg-slate-200/50">
            {doneWidth > 0 && (
              <div className="bg-green-500 transition-all flex items-center justify-center" style={{ width: `${doneWidth}%` }}>
                {doneWidth >= 15 && <span className="text-[9px] font-bold text-white drop-shadow-sm">{Math.round(doneWidth)}%</span>}
              </div>
            )}
            {ipWidth > 0 && (
              <div className="bg-blue-400 transition-all flex items-center justify-center" style={{ width: `${ipWidth}%` }}>
                {ipWidth >= 15 && <span className="text-[9px] font-bold text-white drop-shadow-sm">{Math.round(ipWidth)}%</span>}
              </div>
            )}
            {todoWidth > 0 && (
              <div className="bg-slate-300 transition-all flex items-center justify-center" style={{ width: `${todoWidth}%` }}>
                {todoWidth >= 15 && <span className="text-[9px] font-bold text-white drop-shadow-sm">{Math.round(todoWidth)}%</span>}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4 mt-2 text-[11px]">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-green-500" /> <span className="text-slate-600">Done</span> <span className="font-bold text-slate-700">{doneStories.length}</span></span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-blue-400" /> <span className="text-slate-600">In Progress</span> <span className="font-bold text-slate-700">{inProgressStories.length}</span></span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-slate-300" /> <span className="text-slate-600">Todo</span> <span className="font-bold text-slate-700">{todoStories.length}</span></span>
          </div>
        </div>

        {/* By priority */}
        <div>
          <h4 className="text-[12px] font-semibold text-slate-700 mb-2.5">By Priority</h4>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { label: "High", workItems: highStories, cls: "bg-red-50 text-red-700 border border-red-100", icon: "M8 2l1.5 5H14l-3.5 3 1 5L8 12.5 4.5 15l1-5L2 7h4.5L8 2z", iconCls: "text-red-400" },
              { label: "Medium", workItems: mediumStories, cls: "bg-amber-50 text-amber-700 border border-amber-100", icon: "M3 8h10M3 4h10M3 12h6", iconCls: "text-amber-400" },
              { label: "Low", workItems: lowStories, cls: "bg-slate-50 text-slate-600 border border-slate-100", icon: "M8 3v10M5 10l3 3 3-3", iconCls: "text-slate-400" },
            ].map((p) => (
              <div key={p.label} className={`rounded-lg p-2.5 sm:p-3 ${p.cls}`}>
                <div className="flex items-center gap-1.5 mb-1">
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className={p.iconCls}>
                    <path d={p.icon} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="text-[11px] font-bold">{p.label}</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-[18px] font-extrabold">{p.workItems.length}</span>
                  <span className="text-[10px] opacity-70">({p.workItems.filter((s) => s.status === "DONE").length} done)</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Per-person breakdown */}
        <div>
          <h4 className="text-[12px] font-semibold text-slate-700 mb-2.5">Per Person</h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[480px] text-[12px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200">
                  <th className="px-3 py-2.5 text-left font-semibold text-slate-600">Person</th>
                  <th className="px-3 py-2.5 text-center font-semibold text-green-600">Done</th>
                  <th className="px-3 py-2.5 text-center font-semibold text-blue-600">In Progress</th>
                  <th className="px-3 py-2.5 text-center font-semibold text-slate-500">Todo</th>
                  <th className="px-3 py-2.5 text-center font-semibold text-slate-600">Points</th>
                  <th className="px-3 py-2.5 text-center font-semibold text-slate-600">Rate</th>
                </tr>
              </thead>
              <tbody>
                {Array.from(assigneeMap.entries()).map(([id, a]) => {
                  const total = a.done + a.inProgress + a.todo;
                  const rate = total > 0 ? Math.round((a.done / total) * 100) : 0;
                  return (
                    <tr key={a.name} className="border-b border-slate-100 hover:bg-slate-50/50 transition-colors">
                      <td className="px-3 py-2.5">
                        <UserCardTrigger userId={id === "unassigned" ? null : id} name={a.name} className="group/user flex min-w-0 items-center gap-2">
                          <UserAvatar name={a.name} avatarUrl={a.avatarUrl} className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white ${initialsColor(a.name)}`} />
                          <span className={`font-medium text-slate-800 ${id === "unassigned" ? "" : "group-hover/user:underline"}`}>{a.name}</span>
                        </UserCardTrigger>
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-green-600">{a.done}</td>
                      <td className="px-3 py-2.5 text-center text-blue-600">{a.inProgress}</td>
                      <td className="px-3 py-2.5 text-center text-slate-400">{a.todo}</td>
                      <td className="px-3 py-2.5 text-center font-semibold">{a.donePoints}/{a.points}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${rate >= 80 ? "bg-green-100 text-green-700" : rate >= 50 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-600"}`}>{rate}%</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Incomplete stories list */}
        {(todoStories.length > 0 || inProgressStories.length > 0) && (
          <div>
            <h4 className="text-[12px] font-semibold text-slate-700 mb-2.5">
              Incomplete Stories
              <span className="ml-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-100 px-1.5 text-[10px] font-bold text-amber-700">
                {todoStories.length + inProgressStories.length}
              </span>
            </h4>
            <div className="space-y-1.5">
              {[...inProgressStories, ...todoStories].map((s) => (
                <div key={s.id}
                  className={`flex items-center gap-1.5 sm:gap-2 rounded-lg border border-slate-100 border-l-[3px] ${PRIORITY_LEFT_BORDER[s.priority] ?? "border-l-slate-200"} bg-white px-2 sm:px-3 py-2 hover:bg-slate-50/50 transition-colors`}>
                  {s.taskNumber && <span className="text-[10px] font-mono text-slate-400 bg-slate-100 rounded px-1.5 py-0.5">{spaceKey}-{s.taskNumber}</span>}
                  <span className="flex-1 truncate text-[12px] font-medium text-slate-700">{s.title}</span>
                  <span className={`shrink-0 inline-flex rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${WORK_ITEM_STATUS_BADGE[s.status] ?? ""}`}>{s.status.replace(/_/g, " ")}</span>
                  <span className={`shrink-0 hidden sm:inline-flex rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${PRIORITY_BADGE[s.priority] ?? ""}`}>{s.priority}</span>
                  {s.points > 0 && <span className="hidden sm:inline text-[10px] font-semibold text-slate-500 bg-slate-100 rounded px-1.5 py-0.5">{s.points}pt</span>}
                  {s.assignee ? (
                    <UserCardTrigger userId={s.assignee.id} name={s.assignee.name} className="shrink-0">
                      <UserAvatar name={s.assignee.name} avatarUrl={s.assignee.avatarUrl} className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[7px] font-bold text-white ${initialsColor(s.assignee.name)}`} title={s.assignee.name} />
                    </UserCardTrigger>
                  ) : (
                    <span className="text-[10px] text-slate-300">--</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
