import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import { planRange, type PlanView } from "@/lib/my-work-plan-model";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import { loadWorkEntriesForItemIds } from "@/lib/my-work";
import { creatorOf, clientWorkPlace, type ClientWorkCreator } from "@/lib/crm/clients-work-model";
import { creatorReader, periodWhere } from "@/lib/crm/clients-work-server";
import type { MyWorkItemEntry } from "@/lib/my-work-types";
import { buildFinWeeklyProgress, buildFinWorkCounts, finWeekRange, type FinWeeklyProgress, type FinWorkCountRow, type FinWorkCounts } from "@/lib/finance/fin-work-model";

// OGS-396 — lớp máy chủ của tab "Công việc" (FIN Studio V4) trên /finance?tab=tasks. Server-only, KHÔNG "use server". Luật thuần:
// fin-work-model.ts. Người gọi (trang / action) đã kiểm finance.view trước.
//  - Phạm vi = phạm vi tab Tasks cũ (OGS-201) + Công việc V3: việc khối FINANCE (work_item.area) AND readableWorkItemWhere (thành viên space
//    HR & FIN + Mức bảo mật; CEO thấy hết theo luật đọc việc). Không lộ việc ngoài quyền: danh sách đọc lại qua loadWorkEntriesForItemIds
//    (cũng AND readableWorkItemWhere).
//  - Số 4 thẻ + Weekly progress: 1 truy vấn gọn trên MỌI việc trong cửa sổ kỳ ∪ tuần chứa ngày mốc (tới COUNT_MAX), đếm bằng model — không
//    đếm từ danh sách đã cắt, không theo bộ lọc của trình duyệt.
//  - Danh sách: tối đa FIN_WORK_LIST_MAX việc có ngày trong kỳ + việc chưa có ngày (chỉ để báo số), dạng dòng V3 + nhãn nguồn tạo (OGS-348).

const COUNT_MAX = 20000;
export const FIN_WORK_LIST_MAX = 1500;

const dateOnly = (d: Date | null): Ymd | null => (d ? (d.toISOString().slice(0, 10) as Ymd) : null);

/** 1 việc của bảng: dòng V3 + nguồn tạo. */
export interface FinWorkEntry extends MyWorkItemEntry {
  creator: ClientWorkCreator | null;
}

export interface FinWorkLoad {
  view: PlanView;
  anchor: Ymd;
  today: Ymd;
  /** Lúc tải (ISO) — mốc tính quá hạn. */
  loadedAt: string;
  entries: FinWorkEntry[];
  counts: FinWorkCounts;
  weekly: FinWeeklyProgress;
  /** Có hơn FIN_WORK_LIST_MAX việc → chỉ hiện phần đầu (số trên thẻ vẫn đủ). */
  truncated: boolean;
}

/** Điều kiện "việc FIN người xem đọc được". */
export const finWorkWhere = (session: AuthSession): Prisma.WorkItemWhereInput => ({ AND: [readableWorkItemWhere(session), { area: "FINANCE" }] });

const COUNT_SELECT = {
  id: true,
  status: true,
  deadline: true,
  deadlineAt: true,
  startDate: true,
  updatedAt: true,
} satisfies Prisma.WorkItemSelect;

export async function loadFinWork(session: AuthSession, opts: { view: PlanView; anchor: Ymd; now?: Date }): Promise<FinWorkLoad> {
  const now = opts.now ?? new Date();
  const today = vnYmd(now);
  const range = planRange(opts.view, opts.anchor);
  const week = finWeekRange(opts.anchor);
  const where = finWorkWhere(session);
  const rows = await db.workItem.findMany({
    where: { AND: [where, { OR: [periodWhere(range, today), periodWhere(week, today)] }] },
    select: COUNT_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: COUNT_MAX + 1,
  });
  if (rows.length > COUNT_MAX) console.warn(`[fin-work] việc trong kỳ vượt trần ${COUNT_MAX} — số tính trên ${COUNT_MAX} dòng đầu`);
  const facts: (FinWorkCountRow & { id: string })[] = rows.slice(0, COUNT_MAX).map((r) => ({
    id: r.id,
    status: r.status,
    deadline: dateOnly(r.deadline),
    deadlineTime: dueTimeOf(r.deadlineAt),
    startDate: dateOnly(r.startDate),
    closedAt: r.status === "DONE" ? r.updatedAt.toISOString() : null,
  }));
  const counts = buildFinWorkCounts(facts, range, today, now);
  const weekly = buildFinWeeklyProgress(facts, opts.anchor, today);

  const placed = facts.map((f) => ({ id: f.id, place: clientWorkPlace(f, range, today) })).filter((p) => p.place !== null);
  const ordered = [...placed.filter((p) => p.place?.kind === "dated"), ...placed.filter((p) => p.place?.kind === "noDate")].map((p) => p.id);
  const truncated = ordered.length > FIN_WORK_LIST_MAX;
  const listIds = ordered.slice(0, FIN_WORK_LIST_MAX);
  const [{ items }, creators] = await Promise.all([
    loadWorkEntriesForItemIds(session, listIds, now),
    listIds.length > 0
      ? db.workItem
          .findMany({ where: { id: { in: listIds } }, select: { id: true, reporterId: true, createdAt: true } })
          .then((list) => creatorOf(list, creatorReader))
      : Promise.resolve(new Map<string, ClientWorkCreator | null>()),
  ]);
  const entries: FinWorkEntry[] = items.map((e) => ({ ...e, creator: creators.get(e.id) ?? null }));
  return { view: opts.view, anchor: opts.anchor, today, loadedAt: now.toISOString(), entries, counts, weekly, truncated };
}
