import { notFound } from "next/navigation";
import { getWorkItems } from "@/actions/work-items";
import { getSpace, getSpaceMembers } from "@/actions/spaces";
import { db } from "@/lib/db";
import { withAgentsLast } from "@/lib/system-users-server";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { parseBacklogFilters } from "@/lib/backlog-filter";
import { selectDailyItems, vnDayStart } from "@/lib/daily-view-model";
import { SpaceDaily, type DailyItem } from "@/components/spaces/space-daily";

/**
 * Lần chuyển Xong gần nhất của các việc Xong có sửa trong hôm nay (GMT+7) — chỉ những việc này mới có thể "xong hôm nay".
 * Theo nhật ký trạng thái (taskActivity status → DONE); việc không có dòng nhật ký nào thì lấy lần sửa cuối (như time-insight).
 */
async function doneAtOf(rows: readonly { id: string; status: string; updatedAt: Date }[], now: Date): Promise<Map<string, Date>> {
  const dayStart = vnDayStart(now).getTime();
  const candidates = rows.filter((r) => r.status === "DONE" && r.updatedAt.getTime() >= dayStart);
  if (candidates.length === 0) return new Map();
  const acts = await db.taskActivity.findMany({
    where: { workItemId: { in: candidates.map((r) => r.id) }, field: "status", newValue: "DONE" },
    select: { workItemId: true, createdAt: true },
    orderBy: [{ workItemId: "asc" }, { createdAt: "desc" }],
    distinct: ["workItemId"],
  });
  const last = new Map(acts.map((a) => [a.workItemId, a.createdAt]));
  return new Map(candidates.map((r) => [r.id, last.get(r.id) ?? r.updatedAt]));
}

// Tab Daily (OGS-20): bảng việc hằng ngày của space — Story / Task / Bug chưa xong + xong hôm nay, sắp theo hạn, lọc Người phụ trách
// (?manager= như Backlog), sửa nhanh trên dòng (updateWorkItem) và xoá (luồng xoá của Backlog). Luật chọn / sắp: lib/daily-view-model.ts.
export default async function SpaceDailyPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  // Kiểm thành viên trước mọi lần đọc dữ liệu (như trang Backlog / Board).
  const session = await requireAuth();
  if (!(await canAccessSpace(session, spaceId))) notFound();
  const space = await getSpace(spaceId);
  // Space CRM không có tab Daily.
  if (!space || space.type === "CRM") notFound();

  const [rows, members] = await Promise.all([
    // OGS-118: nhân viên không nhận việc agent không liên quan (lọc ở server) — như Backlog / Board.
    getWorkItems({ spaceId, excludeEpics: true, staffAgentFilter: true }),
    getSpaceMembers(spaceId).then(withAgentsLast),
  ]);
  const now = new Date();
  const doneAt = await doneAtOf(rows, now);
  const items: DailyItem[] = selectDailyItems(
    rows.map((w) => ({ ...w, doneAt: doneAt.get(w.id) ?? null })),
    now,
  ).map((w) => ({
    id: w.id,
    title: w.title,
    status: w.status,
    priority: w.priority,
    points: w.points,
    estimate: w.estimate,
    deadline: w.deadline ? w.deadline.toISOString() : null,
    deadlineAt: w.deadlineAt ? w.deadlineAt.toISOString() : null,
    blockedReason: w.blockedReason,
    taskNumber: w.taskNumber,
    taskCode: w.taskCode,
    workItemType: w.workItemType,
    manager: w.manager,
    reporterId: w.reporterId,
    assigneeId: w.assigneeId,
  }));

  return (
    <SpaceDaily
      items={items}
      members={members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl, isAgent: m.isAgent }))}
      spaceId={spaceId}
      spaceKey={space.key}
      currentUserId={session.user.id}
      initialFilters={parseBacklogFilters(sp, session.user.id)}
      nowIso={now.toISOString()}
    />
  );
}
