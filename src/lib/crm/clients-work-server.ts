import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { IN_DELIVERY } from "@/lib/intake";
import { CLOSED_STATUSES } from "@/lib/work-item-status";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import { planRange, rangeInstants, type PlanRange, type PlanView } from "@/lib/my-work-plan-model";
import { waitingOfRow } from "@/lib/work-waiting-model";
import { growthSourceOf } from "@/lib/crm/growth-source-model";
import { loadWorkEntriesForItemIds } from "@/lib/my-work";
import type { ClientRow } from "@/lib/crm/clients-screen-model";
import type { WorkAreaValue } from "@/lib/tasks/task-area-model";
import type { LiveShiftRow } from "@/lib/crm/clients-work-tree-server";
import type { MyWorkSubtaskEntry } from "@/lib/my-work-types";
import { ActionError } from "@/lib/action-error";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";
import { CREATED_VIA_FIELD } from "@/lib/work-item-source-model";
import { loadClientRows, loadClientsViewer } from "@/lib/crm/clients-screen-server";
import { selectedInScope, workAreaWhere, type ClientsViewer } from "@/lib/crm/clients-screen-model";
import type { KanbanColumn } from "@/lib/my-work-v3-model";
import { moveKanbanTask } from "@/actions/work-items";
import {
  CLIENT_WORK_LIST_MAX,
  CLIENT_WORK_MSG,
  CREATION_CONNECTOR_LOGS_SCANNED,
  buildClientWorkMatrix,
  creatorOf,
  clientWorkPlace,
  serviceOfSource,
  type ClientWorkCountRow,
  type ClientWorkCreationLog,
  type ClientWorkCreatorReader,
  type ClientWorkData,
  type ClientWorkEntry,
  type ClientWorkService,
} from "@/lib/crm/clients-work-model";

// OGS-360 — lớp máy chủ của Tab 4 "Công việc" (Client Studio V3). Server-only, KHÔNG "use server". Luật thuần: clients-work-model.ts.
//  - Phạm vi việc (như cây việc cũ OGS-247 — clients-work-tree-server.ts): việc gắn khách HOẶC có nhãn của khách HOẶC thuộc dự án của khách (đã
//    vào làm), luôn AND readableWorkItemWhere + khối việc của vai (viewer.workAreas — OGS-356: CEO mọi khối, Quản lý / Staff khối Client, Tài
//    chính khối FIN). Khách chỉ trong `rows` (đã lọc theo phạm vi vai). Việc con đi theo việc cha, không đếm riêng.
//  - Bảng số 4 thẻ × 9 chip: 1 truy vấn gọn (chỉ cột cần đếm) trên MỌI việc chính trong phạm vi + cửa sổ kỳ (tới COUNT_MAX), đếm bằng
//    buildClientWorkMatrix — không đếm từ danh sách đã cắt CLIENT_WORK_LIST_MAX.
//  - Danh sách: tối đa CLIENT_WORK_LIST_MAX việc trong kỳ (+ khối "Chưa có ngày"), xếp hạn gần trước, dạng dòng V3 (loadWorkEntriesForItemIds).
//  - Nguồn tạo việc (OGS-348 / TASK-0440, AC7): đọc gộp task_activity + người tạo cho các việc đang hiện (creatorReader), luật ở creatorOf
//    (clients-work-model.ts) = resolveCreationSource như dòng "Nguồn tạo" ở chi tiết việc. Không gọi loadCreationSource từng việc.

/** Trần an toàn của truy vấn đếm (mỗi khách hiếm khi quá vài nghìn việc / kỳ). Vượt → log, số tính trên phần đầu. */
const COUNT_MAX = 20000;
const LIVE_MAX = 300;

const dbDay = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);
/** Cột @db.Date → "YYYY-MM-DD". */
const dateOnly = (d: Date | null): Ymd | null => (d ? (d.toISOString().slice(0, 10) as Ymd) : null);

/** Điều kiện "việc của các khách `ids`" (khách đã kiểm trong phạm vi). Trả null khi không có khách nào. */
export async function clientTaskScopeWhere(session: AuthSession, ids: readonly string[]): Promise<Prisma.WorkItemWhereInput | null> {
  if (ids.length === 0) return null;
  const list = [...ids];
  const [brands, projects] = await Promise.all([
    db.customerBrand.findMany({ where: { customerId: { in: list }, archivedAt: null }, select: { id: true } }),
    readableProjectWhere(session).then((projectWhere) =>
      db.spaceProject.findMany({
        where: {
          AND: [
            projectWhere,
            {
              OR: [
                { crmCustomerLinks: { some: { customerId: { in: list } } } },
                { annex: { is: { clientId: { in: list } } } },
                { issuedAnnex: { is: { clientId: { in: list } } } },
              ],
            },
          ],
        },
        select: { id: true },
        take: 1000,
      }),
    ),
  ]);
  const or: Prisma.WorkItemWhereInput[] = [{ crmCustomerLinks: { some: { customerId: { in: list } } } }];
  if (brands.length > 0) or.push({ brandId: { in: brands.map((b) => b.id) } });
  if (projects.length > 0) or.push({ AND: [IN_DELIVERY, { parent: { projectGroup: { projectId: { in: projects.map((p) => p.id) } } } }] });
  return { OR: or };
}

/** Khối việc của vai (null = mọi khối — CEO). Mảng rỗng = không thấy việc nào. Khối FIN gồm việc FIN gắn khách (workAreaWhere). */
const areaWhere = (areas: readonly WorkAreaValue[] | null): Prisma.WorkItemWhereInput => workAreaWhere(areas);

const OPEN_STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"] as const;

/**
 * Cửa sổ kỳ ở DB (RỘNG hơn luật — clientWorkPlace chọn đúng sau): hạn trong kỳ · Ngày làm trong kỳ · kỳ có hôm nay: việc đang mở có Ngày làm
 * cũ (coi như hôm nay) · không có ngày: đang mở (mọi kỳ) hoặc đã đóng, sửa lần cuối trong kỳ. Bỏ việc Đã hủy.
 * OGS-396: tab Công việc của Tài chính dùng lại (fin-work-server.ts).
 */
export function periodWhere(range: PlanRange, today: Ymd): Prisma.WorkItemWhereInput {
  const inRange = { gte: dbDay(range.start), lte: dbDay(range.end) };
  const { from, to } = rangeInstants(range);
  const or: Prisma.WorkItemWhereInput[] = [
    { deadline: inRange },
    { startDate: inRange },
    { deadline: null, startDate: null, status: { in: [...OPEN_STATUSES] } },
    { deadline: null, startDate: null, status: { in: [...CLOSED_STATUSES] }, updatedAt: { gte: from, lt: to } },
  ];
  if (range.start <= today && today <= range.end) or.push({ status: { in: [...OPEN_STATUSES] }, startDate: { lt: dbDay(range.start) } });
  return { AND: [{ status: { not: "CANCELLED" } }, { OR: or }] };
}

const COUNT_SELECT = {
  id: true,
  status: true,
  deadline: true,
  startDate: true,
  updatedAt: true,
  sourceOfGrowth: true,
  waitingForUserId: true,
  waitingForName: true,
  waitingWhat: true,
  waitingFollowUpDate: true,
} satisfies Prisma.WorkItemSelect;

const CREATION_LOG_FIELDS = ["reporterId", CREATED_VIA_FIELD, VIA_CLAUDE_FIELD] as const;
/**
 * Đọc gộp nguồn tạo (OGS-348) cho các việc đang hiện: 1 truy vấn task_activity (≤ 3 dòng sớm nhất mỗi việc + field — reporterId / createdVia /
 * viaClaude) + 1 truy vấn người tạo. Luật gộp + resolveCreationSource: creatorOf (clients-work-model.ts).
 */
export const creatorReader: ClientWorkCreatorReader = {
  logs: (itemIds) =>
    db.$queryRaw<ClientWorkCreationLog[]>`
      SELECT "workItemId", "field", "oldValue", "newValue" FROM (
        SELECT "workItemId", "field", "oldValue", "newValue", "createdAt", "id",
          ROW_NUMBER() OVER (PARTITION BY "workItemId", "field" ORDER BY "createdAt" ASC, "id" ASC) AS "rn"
        FROM "task_activity"
        WHERE "workItemId" = ANY(${[...itemIds]}::text[]) AND "field" = ANY(${[...CREATION_LOG_FIELDS]}::text[])
      ) AS t
      WHERE t."rn" <= ${CREATION_CONNECTOR_LOGS_SCANNED}
      ORDER BY t."workItemId", t."field", t."createdAt" ASC, t."id" ASC`,
  users: async (userIds) => {
    const rows = await db.user.findMany({
      where: { id: { in: [...userIds] } },
      select: { id: true, name: true, agentTokens: { select: { id: true }, take: 1 } },
    });
    return new Map(rows.map((u) => [u.id, { name: u.name, isBot: u.agentTokens.length > 0 }]));
  },
};

export interface ClientWorkLoad extends ClientWorkData {
  /** Ca live (thẻ Lịch Livestream) trong kỳ của các việc nguồn Livestream. */
  liveShifts: LiveShiftRow[];
}

/** Dữ liệu tab Công việc của các khách `customerIds` (phải nằm trong `rows`) ở kỳ `view` / `anchor`. */
export async function loadClientWork(
  session: AuthSession,
  rows: readonly ClientRow[],
  customerIds: readonly string[],
  opts: { areas: readonly WorkAreaValue[] | null; view: PlanView; anchor: Ymd; now?: Date },
): Promise<ClientWorkLoad> {
  const now = opts.now ?? new Date();
  const today = vnYmd(now);
  const range = planRange(opts.view, opts.anchor);
  const base = { view: opts.view, anchor: opts.anchor, today, loadedAt: now.toISOString() };
  const inScope = new Set(rows.map((r) => r.id));
  const ids = customerIds.filter((id) => inScope.has(id));
  const scope = await clientTaskScopeWhere(session, ids);
  if (!scope || (opts.areas && opts.areas.length === 0)) {
    return { ...base, entries: [], matrix: buildClientWorkMatrix([], range, today), truncated: false, liveShifts: [] };
  }
  const where: Prisma.WorkItemWhereInput = { AND: [readableWorkItemWhere(session), areaWhere(opts.areas), scope] };

  const countRows = await db.workItem.findMany({
    where: { AND: [where, periodWhere(range, today)] },
    select: COUNT_SELECT,
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    take: COUNT_MAX + 1,
  });
  if (countRows.length > COUNT_MAX) console.warn(`[clients-work] việc trong kỳ vượt trần ${COUNT_MAX} — số tính trên ${COUNT_MAX} dòng đầu`);
  const service = new Map<string, ClientWorkService>();
  const facts: (ClientWorkCountRow & { id: string; closedAt: string | null })[] = countRows.slice(0, COUNT_MAX).map((r) => {
    const s = serviceOfSource(growthSourceOf(r.sourceOfGrowth));
    service.set(r.id, s);
    return {
      id: r.id,
      status: r.status,
      deadline: dateOnly(r.deadline),
      startDate: dateOnly(r.startDate),
      waiting: waitingOfRow(r),
      service: s,
      // Đủ để biết việc đã đóng không ngày có thuộc kỳ không (danh sách dùng ngày đóng theo lịch sử — loadWorkEntriesForItemIds).
      closedAt: r.status === "DONE" ? r.updatedAt.toISOString() : null,
    };
  });
  const matrix = buildClientWorkMatrix(facts, range, today);

  // Danh sách: việc trong kỳ (theo hạn) trước, khối "Chưa có ngày" sau; tối đa CLIENT_WORK_LIST_MAX.
  const placed = facts.map((f) => ({ id: f.id, place: clientWorkPlace(f, range, today) })).filter((p) => p.place !== null);
  const ordered = [...placed.filter((p) => p.place?.kind === "dated"), ...placed.filter((p) => p.place?.kind === "noDate")].map((p) => p.id);
  const truncated = ordered.length > CLIENT_WORK_LIST_MAX;
  const listIds = ordered.slice(0, CLIENT_WORK_LIST_MAX);
  const [{ items, subtasks }, liveShifts, creators] = await Promise.all([
    loadWorkEntriesForItemIds(session, listIds, now),
    loadLiveShifts(where, range),
    // Nguồn tạo (AC7): chỉ các việc đang hiện (listIds — đã lọc quyền + khối + khách).
    listIds.length > 0
      ? db.workItem
          .findMany({ where: { id: { in: listIds } }, select: { id: true, reporterId: true, createdAt: true } })
          .then((rows) => creatorOf(rows, creatorReader))
      : Promise.resolve(new Map<string, ClientWorkEntry["creator"]>()),
  ]);
  const subsOf = new Map<string, MyWorkSubtaskEntry[]>();
  for (const s of subtasks) {
    const list = subsOf.get(s.workItemId) ?? [];
    list.push(s);
    subsOf.set(s.workItemId, list);
  }
  const entries: ClientWorkEntry[] = items.map((e) => ({
    ...e,
    service: service.get(e.id) ?? "other",
    creator: creators.get(e.id) ?? null,
    subtasks: subsOf.get(e.id) ?? [],
  }));
  return { ...base, entries, matrix, truncated, liveShifts };
}

const HM = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

/** Ca live (time_block.isLiveShift) bắt đầu trong kỳ, gắn việc nguồn Livestream trong phạm vi — thẻ "Lịch Livestream" (giữ như OGS-247). */
async function loadLiveShifts(where: Prisma.WorkItemWhereInput, range: PlanRange): Promise<LiveShiftRow[]> {
  const { from, to } = rangeInstants(range);
  const rows = await db.timeBlock.findMany({
    where: { isLiveShift: true, startAt: { gte: from, lt: to }, workItem: where },
    select: {
      id: true,
      title: true,
      startAt: true,
      endAt: true,
      user: { select: { id: true, name: true } },
      workItem: { select: { sourceOfGrowth: true, brand: { select: { name: true } } } },
    },
    orderBy: { startAt: "asc" },
    take: LIVE_MAX,
  });
  return rows
    .filter((r) => growthSourceOf(r.workItem?.sourceOfGrowth) === "livestream")
    .map((r) => ({
      id: r.id,
      day: vnYmd(r.startAt),
      time: `${HM.format(r.startAt)}–${HM.format(r.endAt)}`,
      brandName: r.workItem?.brand?.name ?? null,
      pic: r.user,
      title: r.title,
    }));
}

/**
 * Việc chính / việc con (`kind`, `id`) có thuộc phạm vi tab của người xem không (khách đang xem + khối việc + quyền xem) — action đổi trạng
 * thái của tab kiểm trước khi ghi.
 */
export async function isClientWorkTask(
  session: AuthSession,
  customerIds: readonly string[],
  areas: readonly WorkAreaValue[] | null,
  task: { kind: "item" | "subtask"; id: string },
): Promise<boolean> {
  if (areas && areas.length === 0) return false;
  const scope = await clientTaskScopeWhere(session, customerIds);
  if (!scope) return false;
  const where: Prisma.WorkItemWhereInput = { AND: [readableWorkItemWhere(session), areaWhere(areas), scope] };
  if (task.kind === "item") return (await db.workItem.count({ where: { AND: [where, { id: task.id }] } })) > 0;
  return (await db.subtask.count({ where: { id: task.id, workItem: where } })) > 0;
}

// ---------- Kiểm quyền + đổi trạng thái (action của tab và API /api/v1/clients/:id/work/status dùng chung) ----------

/** Người xem + khách trong phạm vi + các khách của tab (1 khách đang chọn hoặc mọi khách trong phạm vi). Vai không vào được / khách ngoài phạm vi → lỗi. */
export async function clientWorkScope(
  session: AuthSession,
  spaceId: string,
  customerId: string | null,
): Promise<{ viewer: ClientsViewer; rows: ClientRow[]; ids: string[] }> {
  const viewer = await loadClientsViewer(session);
  if (!viewer.canEnter) throw new ActionError(CLIENT_WORK_MSG.denied);
  const rows = await loadClientRows(session, spaceId);
  if (customerId && !selectedInScope(rows, customerId)) throw new ActionError(CLIENT_WORK_MSG.notInScope);
  return { viewer, rows, ids: customerId ? [customerId] : rows.map((r) => r.id) };
}

/**
 * Đổi trạng thái 1 việc từ tab Công việc (kéo / menu Kanban). Người chỉ xem (bot) → CLIENT_WORK_MSG.readOnly (API: 403); Tài chính được sửa việc khối FIN (Anna 29/12); việc phải thuộc khách +
 * khối việc của người xem; rồi đi đúng luật Kanban V3 (moveKanbanTask: việc cần duyệt không sang Xong, Đang chờ bắt buộc lý do, quyền sửa việc).
 */
export async function moveClientWorkTaskFor(
  session: AuthSession,
  input: { spaceId: string; customerId: string | null; kind: "item" | "subtask"; id: string; status: KanbanColumn; blockedReason: string | null },
) {
  const { viewer, ids } = await clientWorkScope(session, input.spaceId, input.customerId);
  if (!viewer.can.editWork) throw new ActionError(CLIENT_WORK_MSG.readOnly);
  if (!(await isClientWorkTask(session, ids, viewer.workAreas, { kind: input.kind, id: input.id }))) throw new ActionError(CLIENT_WORK_MSG.notInScope);
  return moveKanbanTask({ kind: input.kind, id: input.id, status: input.status, blockedReason: input.blockedReason });
}
