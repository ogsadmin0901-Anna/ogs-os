import Link from "next/link";
import { PRIORITY_BADGE, WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import { formatDayMonth, vnYmd } from "@/lib/calendar-time";
import { UserAvatar } from "@/components/ui/user-avatar";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { SprintDetailItem } from "@/lib/sprint-detail";

// 1 nhóm việc ở trang chi tiết sprint. Cột cuối đổi theo nhóm: đã hoàn thành → ngày xong (giờ VN) · đã chuyển đi → đang ở đâu.

export type SprintItemTableKind = "done" | "open" | "moved";

const TH = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500";

const LAST_COLUMN: Record<SprintItemTableKind, string | null> = {
  done: "Xong ngày",
  open: null,
  moved: "Hiện ở",
};

function WhereNow({ item }: { item: SprintDetailItem }) {
  if (!item.currentSprint) return <span className="text-slate-600">Backlog</span>;
  return <span className="text-slate-700 [overflow-wrap:anywhere]">{item.currentSprint.name}</span>;
}

export function SprintItemTable({ spaceId, items, kind }: { spaceId: string; items: SprintDetailItem[]; kind: SprintItemTableKind }) {
  const lastColumn = LAST_COLUMN[kind];
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[640px] text-[13px]">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/80">
            <th className={`${TH} w-[130px]`}>Key</th>
            <th className={TH}>Tiêu đề</th>
            <th className={`${TH} w-[110px]`}>Trạng thái</th>
            <th className={`${TH} w-[160px]`}>Người làm</th>
            <th className={`${TH} w-[64px] text-right`}>Points</th>
            {lastColumn && <th className={`${TH} w-[120px]`}>{lastColumn}</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const href = `/spaces/${spaceId}/work-items/${item.id}`;
            return (
              <tr key={item.id} data-sprint-item={item.id} className="border-b border-slate-100 transition-colors last:border-0 hover:bg-slate-50">
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    {item.type && (
                      <span className="text-[12px]" style={{ color: item.type.color }} title={item.type.name} aria-label={item.type.name}>
                        {item.type.icon}
                      </span>
                    )}
                    {item.key && (
                      <Link href={href} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 hover:text-blue-600">
                        {item.key}
                      </Link>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2">
                  <div className="flex min-w-0 items-start gap-1">
                    <RiskFlagBadge item={item} typeName={item.type?.name} />
                    <Link href={href} className="min-w-0 font-medium text-slate-800 [overflow-wrap:anywhere] hover:text-blue-600 hover:underline">
                      {item.title}
                    </Link>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${PRIORITY_BADGE[item.priority] ?? ""}`}>
                      {item.priority}
                    </span>
                    {item.subtasks.total > 0 && (
                      <span className="text-[12px] text-slate-500">
                        Subtask {item.subtasks.done}/{item.subtasks.total}
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2">
                  <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${WORK_ITEM_STATUS_BADGE[item.status] ?? "border-slate-200 bg-slate-100 text-slate-600"}`}>
                    {item.status.replace(/_/g, " ")}
                  </span>
                </td>
                <td className="px-3 py-2">
                  {item.assignee ? (
                    <UserCardTrigger userId={item.assignee.id} name={item.assignee.name} className="group/user flex min-w-0 items-center gap-2">
                      <UserAvatar
                        name={item.assignee.name}
                        avatarUrl={item.assignee.avatarUrl}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-500 text-[9px] font-bold text-white"
                      />
                      <span className="truncate text-slate-700 group-hover/user:underline">{item.assignee.name}</span>
                    </UserCardTrigger>
                  ) : (
                    <span className="text-slate-500">Chưa giao</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-600">{item.points > 0 ? item.points : "—"}</td>
                {kind === "done" && (
                  <td className="px-3 py-2 tabular-nums text-slate-600">{item.doneAt ? formatDayMonth(vnYmd(new Date(item.doneAt))) : "—"}</td>
                )}
                {kind === "moved" && (
                  <td className="px-3 py-2">
                    <WhereNow item={item} />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
