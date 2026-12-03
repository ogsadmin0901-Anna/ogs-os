import Link from "next/link";
import { notFound } from "next/navigation";
import { getRelease } from "@/actions/releases";
import { WORK_ITEM_STATUS_BADGE, PRIORITY_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";

const STATUS_BADGE: Record<string, string> = {
  PLANNING: "bg-slate-100 text-slate-600 border-slate-200",
  IN_PROGRESS: "bg-blue-50 text-blue-700 border-blue-200",
  RELEASED: "bg-green-50 text-green-700 border-green-200",
};
const STATUS_LABELS: Record<string, string> = {
  PLANNING: "Unreleased", IN_PROGRESS: "In Progress", RELEASED: "Released",
};

export default async function ReleaseDetailPage({ params }: { params: Promise<{ spaceId: string; releaseId: string }> }) {
  const { spaceId, releaseId } = await params;
  const release = await getRelease(releaseId);
  if (!release) return notFound();

  const spaceKey = release.space?.key ?? "";
  const done = release.workItems.filter((s) => s.status === "DONE").length;
  const inProgress = release.workItems.filter((s) => s.status === "IN_PROGRESS").length;
  const todo = release.workItems.filter((s) => s.status === "TODO").length;
  const totalPts = release.workItems.reduce((a, s) => a + s.points, 0);
  const donePts = release.workItems.filter((s) => s.status === "DONE").reduce((a, s) => a + s.points, 0);
  const pct = release.workItems.length > 0 ? Math.round((done / release.workItems.length) * 100) : 0;

  return (
    <div className="max-w-5xl space-y-6">
      {/* Back link */}
      <Link href={`/spaces/${spaceId}/releases`}
        className="inline-flex items-center gap-1 text-[13px] text-slate-500 hover:text-slate-700">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Back to Releases
      </Link>

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[22px] font-bold text-slate-900">{release.name}</h1>
            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[release.status] ?? ""}`}>
              {STATUS_LABELS[release.status] ?? release.status}
            </span>
          </div>
          {release.description && <p className="mt-1 text-[14px] text-slate-500">{release.description}</p>}
        </div>
      </div>

      {/* Dates + Progress summary */}
      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-400 uppercase">Start date</div>
          <div className="mt-1 text-[14px] font-semibold text-slate-800">
            {release.startDate ? formatDate(release.startDate) : "—"}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-400 uppercase">Release date</div>
          <div className="mt-1 text-[14px] font-semibold text-slate-800">
            {release.releaseDate ? formatDate(release.releaseDate) : "—"}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-400 uppercase">Progress</div>
          <div className="mt-1 text-[14px] font-semibold text-slate-800">{pct}%</div>
          <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
            {done > 0 && <div className="h-full bg-green-500" style={{ width: `${(done / release.workItems.length) * 100}%` }} />}
            {inProgress > 0 && <div className="h-full bg-blue-400" style={{ width: `${(inProgress / release.workItems.length) * 100}%` }} />}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-400 uppercase">Story Points</div>
          <div className="mt-1 text-[14px] font-semibold text-slate-800">{donePts} / {totalPts}</div>
        </div>
      </div>

      {/* Status breakdown */}
      <div className="flex items-center gap-6 text-[13px]">
        <span className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-green-500" />
          <strong>Done:</strong> {done} work items
        </span>
        <span className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-blue-400" />
          <strong>In progress:</strong> {inProgress} work items
        </span>
        <span className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-slate-300" />
          <strong>To do:</strong> {todo} work items
        </span>
      </div>

      {/* Work items table */}
      <div>
        <h2 className="text-[14px] font-semibold text-slate-800 mb-3">
          Work Items ({release.workItems.length})
        </h2>

        {release.workItems.length === 0 ? (
          <div className="rounded-lg border-2 border-dashed border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">
            No work items in this release
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80">
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Key</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Title</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[100px]">Status</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[90px]">Priority</th>
                  <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[120px]">Assignee</th>
                  <th className="px-4 py-2.5 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[60px]">Points</th>
                </tr>
              </thead>
              <tbody>
                {release.workItems.map((story) => {
                  const key = story.taskNumber ? `${spaceKey}-${story.taskNumber}` : null;
                  return (
                    <tr key={story.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50 transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {story.workItemType && (
                            <span className="text-[12px]" style={{ color: story.workItemType.color }}>{story.workItemType.icon}</span>
                          )}
                          {key && (
                            <Link href={`/spaces/${spaceId}/work-items/${story.id}`}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono font-medium text-slate-500 hover:text-blue-600">
                              {key}
                            </Link>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex min-w-0 items-start gap-1">
                          <RiskFlagBadge item={story} />
                          <Link href={`/spaces/${spaceId}/work-items/${story.id}`}
                            className="min-w-0 text-[13px] font-medium text-slate-800 hover:text-blue-600">{story.title}</Link>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${WORK_ITEM_STATUS_BADGE[story.status] ?? ""}`}>
                          {story.status.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${PRIORITY_BADGE[story.priority] ?? ""}`}>
                          {story.priority}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[12px] text-slate-600">
                        {story.assignee ? (
                          <UserCardTrigger userId={story.assignee.id} name={story.assignee.name} className="hover:underline">
                            {story.assignee.name}
                          </UserCardTrigger>
                        ) : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[12px] font-semibold text-slate-600">
                        {story.points > 0 ? story.points : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
