import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import { planRange, type PlanView } from "@/lib/my-work-plan-model";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import { loadWorkEntriesForItemIds } from "@/lib/my-work";
import { creatorOf, clientWorkPlace, type ClientWorkCreator } from "@/lib/crm/clients-work-model";
import { creatorReader, periodWhere } from "@/lib/crm/clients-work-server";
import type { KanbanColumn } from "@/lib/my-work-v3-model";
import type { FinWorkCountRow } from "@/lib/finance/fin-work-model";
import type { MyWorkItemEntry } from "@/lib/my-work-types";
import { moveKanbanTask } from "@/actions/work-items";
import {
  PEOPLE_WORK_MSG,
  buildPeopleWorkCounts,
  canEditPeopleWork,
  peopleWorkAreaWhere,
  peopleWorkProgress,
  type PeopleWorkCounts,
  type PeopleWorkProgress,
} from "@/lib/hr/people-work-model";

// OGS-418 — lớp máy chủ của tab "Công việc" của People (/hr/work). Server-only, KHÔNG "use server". Luật thuần: people-work-model.ts.
// Theo mẫu fin-work-server.ts (OGS-396) — không sửa file FIN. Người gọi (trang / action) đã qua cổng People (requireHrDirectory*).
//  - Phạm vi = việc khối PEOPLE (work_item.area) AND readableWorkItemWhere (thành viên space + Mức bảo mật; CEO theo luật đọc việc). Việc Tài
//    chính trong space HR & FIN KHÔNG vào (AC2). Danh sách đọc lại qua loadWorkEntriesForItemIds (cũng AND readableWorkItemWhere).
//  - Số 4 thẻ + thanh tiến độ: 1 truy vấn gọn trên MỌI việc trong cửa sổ kỳ đang chọn (tới COUNT_MAX), đếm bằng model — không đếm từ danh sách
//    đã cắt, không theo bộ lọc, không tính việc chưa có ngày.
//  - Danh sách: tối đa PEOPLE_WORK_LIST_MAX việc (có ngày trong kỳ trước, rồi việc chưa có ngày → nhóm Backlog), dạng dòng V3 + nguồn tạo.
//  - Kéo Kanban: chỉ việc thuộc tab + người xem không phải bot, rồi đi đúng moveKanbanTask (kiểm quyền SỬA việc, luật duyệt, lịch sử).

const COUNT_MAX = 20000;
export const PEOPLE_WORK_LIST_MAX = 1500;

const dateOnly = (d: Date | null): Ymd | null => (d ? (d.toISOString().slice(0, 10) as Ymd) : null);

/** 1 việc của bảng: dòng V3 + nguồn tạo (Anna / ChatGPT / Agent…). */
export interface PeopleWorkEntry extends MyWorkItemEntry {
  creator: ClientWorkCreator | null;
}

export interface PeopleWorkLoad {
  view: PlanView;
  anchor: Ymd;
  today: Ymd;
  /** Lúc tải (ISO) — mốc tính quá hạn. */
  loadedAt: string;
  entries: PeopleWorkEntry[];
  counts: PeopleWorkCounts;
  progress: PeopleWorkProgress;
  /** Có hơn PEOPLE_WORK_LIST_MAX việc → chỉ hiện phần đầu (số trên thẻ vẫn đủ). */
  truncated: boolean;
}

/** Điều kiện "việc Nhân sự người xem đọc được". */
export const peopleWorkWhere = (session: AuthSession): Prisma.WorkItemWhereInput => ({ AND: [readableWorkItemWhere(session), peopleWorkAreaWhere()] });

const COUNT_SELECT = {
  id: true,
  status: true,
  deadline: true,
  deadlineAt: true,
  startDate: true,
  updatedAt: true,
} satisfies Prisma.WorkItemSelect;

export async function loadPeopleWork(session: AuthSession, opts: { view: PlanView; anchor: Ymd; now?: Date }): Promise<PeopleWorkLoad> {
  const now = opts.now ?? new Date();
  const today = vnYmd(now);
  const range = planRange(opts.view, opts.anchor);
  const rows = await db.workItem.findMany({
    where: { AND: [peopleWorkWhere(session), periodWhere(range, today)] },
    select: COUNT_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: COUNT_MAX + 1,
  });
  if (rows.length > COUNT_MAX) console.warn(`[people-work] việc trong kỳ vượt trần ${COUNT_MAX} — số tính trên ${COUNT_MAX} dòng đầu`);
  const facts: (FinWorkCountRow & { id: string })[] = rows.slice(0, COUNT_MAX).map((r) => ({
    id: r.id,
    status: r.status,
    deadline: dateOnly(r.deadline),
    deadlineTime: dueTimeOf(r.deadlineAt),
    startDate: dateOnly(r.startDate),
    closedAt: r.status === "DONE" ? r.updatedAt.toISOString() : null,
  }));
  const counts = buildPeopleWorkCounts(facts, range, today, now);

  const placed = facts.map((f) => ({ id: f.id, place: clientWorkPlace(f, range, today) })).filter((p) => p.place !== null);
  const ordered = [...placed.filter((p) => p.place?.kind === "dated"), ...placed.filter((p) => p.place?.kind === "noDate")].map((p) => p.id);
  const truncated = ordered.length > PEOPLE_WORK_LIST_MAX;
  const listIds = ordered.slice(0, PEOPLE_WORK_LIST_MAX);
  const [{ items }, creators] = await Promise.all([
    loadWorkEntriesForItemIds(session, listIds, now),
    listIds.length > 0
      ? db.workItem
          .findMany({ where: { id: { in: listIds } }, select: { id: true, reporterId: true, createdAt: true } })
          .then((list) => creatorOf(list, creatorReader))
      : Promise.resolve(new Map<string, ClientWorkCreator | null>()),
  ]);
  const entries: PeopleWorkEntry[] = items.map((e) => ({ ...e, creator: creators.get(e.id) ?? null }));
  return { view: opts.view, anchor: opts.anchor, today, loadedAt: now.toISOString(), entries, counts, progress: peopleWorkProgress(counts), truncated };
}

/** Kéo card / menu đổi trạng thái ở Kanban của tab: bot bị chặn, việc phải thuộc khối Nhân sự + đọc được, rồi luồng sửa việc có sẵn. */
export async function movePeopleWorkTaskFor(session: AuthSession, input: { id: string; status: KanbanColumn; blockedReason: string | null }) {
  if (!canEditPeopleWork(session.user.role)) throw new ActionError(PEOPLE_WORK_MSG.readOnly);
  const inScope = await db.workItem.findFirst({ where: { AND: [peopleWorkWhere(session), { id: input.id }] }, select: { id: true } });
  if (!inScope) throw new ActionError(PEOPLE_WORK_MSG.notInScope);
  return moveKanbanTask({ kind: "item", id: input.id, status: input.status, blockedReason: input.blockedReason });
}
