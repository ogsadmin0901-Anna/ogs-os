import "server-only";
import { STAGE_SELECT, stageOfRow } from "@/lib/work-stage-select";
import { CLOSED_STATUSES, isClosedStatus } from "@/lib/work-item-status";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { hrFinHiddenWhere } from "@/lib/hr-fin/hr-fin-access";
import { workViewWhere } from "@/lib/tasks/work-view-model";
import { addDays, calendarWeekStart, vnInstant, vnToday, type Ymd } from "@/lib/calendar-time";
import { planRange, rangeInstants, type PlanView } from "@/lib/my-work-plan-model";
import { monthStart } from "@/lib/calendar-month";
import {
  noteForSearch,
  spaceAudienceOf,
  spaceKeyOf,
  spaceRowsFor,
  type MyWorkSpaceRow,
  type PlanSpaceKey,
} from "@/lib/my-work-space-model";
import { splitBlockSeconds } from "@/lib/calendar-task-metrics";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { readableSpaceWhere, readableWorkItemWhere, securityLevelWhere, type AuthzSession } from "@/lib/authz";
import { visibleWorkItemWhere } from "@/lib/time-block-access";
import { ITEM_TYPE, NOT_EPIC, OPEN, PERSON, dateOnly, itemKey } from "@/lib/time-block-queries";
import { findChecklistCounts, findTaskMinutesAcrossSpaces, NO_MINUTES } from "@/lib/time-block-task-minutes";
import type { CalendarChecklistCount, CalendarMinutes } from "@/lib/time-block-types";
import { loadWaiting } from "@/lib/waiting/waiting-load";
import { planReviewHref } from "@/lib/waiting/waiting-where";
import { dueTimeOf } from "@/lib/work-item-deadline-model";
import { DEAL_TYPE_NAME, aiEntriesOf, hasAiSection } from "@/lib/my-work-sections-model";
import { isCreatedForOthers, scopePeopleWhere } from "@/lib/my-work-created-model";
import { findArchivedIds, findDeleteFlags } from "@/lib/my-work-archive";
import { findMyOrder, findMyWorkSort } from "@/lib/my-work-order";
import { waitingOfRow } from "@/lib/work-waiting-model";
import { getAgentUserIds } from "@/lib/system-users-server";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { kanbanNeedsApproval, v3DayOf } from "@/lib/my-work-v3-model";
import {
  type MyTaskDayMarks,
  type MyWorkAiEntry,
  type MyWorkCustomer,
  type MyWorkData,
  type MyWorkNamed,
  type MyWorkScope,
  type MyWorkDoneEntry,
  type MyWorkEntry,
  type MyWorkItemEntry,
  type MyWorkNextBlock,
  type MyWorkSubtaskEntry,
} from "@/lib/my-work-types";

// "Việc của tôi" (/my-tasks): work item (không gồm Epic) + subtask CHƯA XONG giao cho tôi, ở mọi space tôi còn là thành
// viên (ADMIN: mọi space), qua security level, chỉ việc đã quyết định làm (IN_DELIVERY — đề xuất ở Discovery không phải
// việc của tôi). Subtask theo quyền + Discovery của việc cha. Mỗi việc kèm số liệu thời gian từ khối trên Calendar của
// space đó (src/lib/time-block-task-minutes.ts — cùng luật với Calendar) + checklist + khối kế tiếp.
// Server-only, không "use server" (page gọi thẳng sau requireAuth). Mọi truy vấn có trần; vượt trần → log + cờ `capped`.
// OGS-56: phạm vi xem (`query.assignees` — Team / Toàn công ty, kiểm quyền ở src/lib/my-work-scope.ts) + dự án, khách hàng, người làm.
// OGS-179: việc chờ tôi duyệt (Người duyệt = tôi) KHÔNG trộn vào danh sách / lịch nữa — chỉ ở nút "Chờ tôi duyệt" (src/lib/approvals).
// OGS-151: tách 3 tab (luật: src/lib/my-work-sections-model.ts) — `entries` = task của người, KHÔNG gồm Deal; `deals` = Deal tôi phụ
// trách còn mở (mọi phạm vi);
// `ai` = việc agent cần chính tôi (dữ liệu trang "Chờ tôi" — loadWaiting), chỉ Admin hệ thống (không tính quyền "Xem tất cả việc");
// người khác: null (không có tab).
// OGS-173: tab Việc của tôi = kế hoạch Ngày / Tuần / Tháng — tải THEO KHOẢNG NGÀY của chế độ đang xem (query.plan), không trần 300
// (chỉ trần an toàn PLAN_SAFETY_CAP). Lọc ưu tiên / Không gian / ô trạng thái + đếm: my-work-plan-model.ts (dùng chung với
// GET /api/v1/tasks — src/lib/tasks/task-plan.ts).
// OGS-187: bỏ tab Deal (không nạp Deal nữa) · tab AI cho CEO (ceo / v63_ceo) + Admin hệ thống (hasAiSection) · mỗi việc kèm khách (mã —
// tính màu), area, ghi chú (để tìm), cờ Riêng tư (OGS-175) · `spaces` = Không gian người xem thấy theo bảng quyền (findMySpaces) · việc FIN
// gắn khách chỉ CEO / Admin / Finance thấy ở màn này (finClientHiddenWhere) · chấm lịch nhỏ theo tháng (loadMyTaskDayMarks). Mọi truy
// vấn việc vẫn đi qua readableWorkItemWhere / workViewWhere (OGS-174) + lọc Riêng tư ở src/lib/db.ts (OGS-175).
// OGS-278: Ngày của hôm nay (mặc định — cũng là dữ liệu của bản điện thoại) tải thêm MỌI việc chưa xong (kể cả hạn xa hơn 7 ngày — chip
// "Tất cả") + việc đã đóng trong LIST_CLOSED_DAYS ngày gần nhất (trạng thái Hoàn thành / Đã huỷ / Đã lưu trữ của bảng Lọc). Vẫn giữ trần
// PLAN_SAFETY_CAP. Bản máy tính không đổi: buildPlan chỉ giữ việc thuộc ngày đang xem.
// OGS-311: mỗi việc kèm trạng thái "Đang chờ" (`waiting` — chỉ work item, subtask không có). Ngày của hôm nay đã tải mọi việc chưa xong nên
// việc tới ngày follow-up (hạn xa / chưa có hạn) vẫn có để đưa vào "Hôm nay" (my-work-plan-model.ts planDayOf).
// OGS-309: mỗi việc kèm Nhãn hàng (WorkItem.brand; việc con theo việc cha) trong cùng truy vấn + `viewerId` (Nhóm theo PIC xếp người xem
// đầu). Quyền xem không đổi.
// OGS-349: (1) kỳ Tuần / Tháng có hôm nay tải thêm việc đang mở có Ngày làm cũ (trước kỳ — V3 coi Ngày làm cũ là hôm nay); (2) ngày đóng
// (`closedAt`) = lúc đổi sang trạng thái đóng hiện tại theo lịch sử việc (task_activity / subtask_activity, field "status"); không có lịch
// sử → lần sửa cuối. Việc đóng trong kỳ theo lịch sử cũng được tải (dù sửa lại sau đó); (3) cờ `needsApproval` (Kanban không kéo thẳng
// sang Done — luật kanbanNeedsApproval, máy chủ kiểm lại ở actions/work-items.ts moveKanbanTask).

/** Trần việc / subtask đọc để tính chấm lịch nhỏ của 1 tháng. */
const DAY_MARK_CAP = 5000;
/** Trần khối chưa kết thúc (tìm khối kế tiếp) và khối của tôi trong tuần. */
const NEXT_BLOCK_CAP = 2000;
const WEEK_BLOCK_CAP = 1000;
const DONE_LIMIT = 10;
/** Trần an toàn của kế hoạch (mỗi loại) — chặn truy vấn vô hạn; vượt → log + cờ `capped` (không phải trần 300 cũ). */
const PLAN_SAFETY_CAP = 5000;
/** Cột phải "Hạn 7 ngày tới" cần việc chưa xong hạn từ hôm nay tới 7 ngày sau — tải kèm mọi chế độ. */
const UPCOMING_DAYS = 7;
/** OGS-278: bản điện thoại xem lại việc đã đóng (Hoàn thành / Đã huỷ / Đã lưu trữ) trong ngần này ngày gần nhất. */
const LIST_CLOSED_DAYS = 30;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;

const SPACE_SELECT = { select: { id: true, key: true, name: true } } as const;
const SPRINT_SELECT = { select: { id: true, name: true } } as const;
const NAMED_SELECT = { select: { id: true, name: true } } as const;
/** Khách: id + tên + mã (OGS-187 — màu Không gian theo mã khách). */
const CUSTOMER_SELECT = { select: { id: true, name: true, code: true } } as const;
/** Dự án của Epic (SpaceProjectEpic → SpaceProject) — chỉ tên. */
const PROJECT_OF = { select: { project: NAMED_SELECT } } as const;
/** Khách gắn qua bảng nối (OGS-61) — dùng khi việc chưa có `customer` trực tiếp; lấy khách gắn sớm nhất. */
const LINKED_CUSTOMER = { select: { customer: CUSTOMER_SELECT }, orderBy: { createdAt: "asc" }, take: 1 } as const;
/** Việc cha (Epic) kèm dự án của nó. */
const PARENT_SELECT = {
  select: { id: true, title: true, taskNumber: true, taskCode: true, space: { select: { key: true } }, projectGroup: PROJECT_OF },
} as const;

/** Space của việc + loại space (cờ cần duyệt: space HR & FIN trình thẳng CEO). */
const ITEM_SPACE_SELECT = { select: { id: true, key: true, name: true, type: true } } as const;

const ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  taskNumber: true, taskCode: true,
  estimate: true,
  deadline: true,
  deadlineAt: true,
  // OGS-312: Ngày làm + số lần tự dời (nhóm Hôm nay của Tập trung, nhãn "dời N lần").
  startDate: true,
  rolloverCount: true,
  workspace: true,
  area: true,
  description: true,
  updatedAt: true,
  space: ITEM_SPACE_SELECT,
  sprint: SPRINT_SELECT,
  workItemType: ITEM_TYPE,
  parent: PARENT_SELECT,
  assignee: PERSON,
  // Nhãn "Mình tạo" (việc mình tạo đang giao người khác — OGS-235 / OGS-239).
  reporterId: true,
  // OGS-349: cờ cần duyệt (Người duyệt / Người duyệt mốc).
  reviewerId: true,
  approverId: true,
  customer: CUSTOMER_SELECT,
  crmCustomerLinks: LINKED_CUSTOMER,
  // OGS-309: Nhãn hàng (hiện trên dòng việc khi Nhóm theo Brand/Client) — cùng truy vấn, không truy vấn riêng từng việc.
  brand: NAMED_SELECT,
  projectGroup: PROJECT_OF,
  isPrivate: true,
  // OGS-311: "Đang chờ" (nhãn "Chờ: tên", nhóm Follow-up, lọc Chờ người khác).
  waitingForUserId: true,
  waitingForName: true,
  waitingWhat: true,
  waitingFollowUpDate: true,
  waitingForUser: { select: { name: true } },
  // Giai đoạn việc agent làm (Chờ duyệt / Chờ phát hành… — lib/work-stage-model.ts).
  ...STAGE_SELECT,
} satisfies Prisma.WorkItemSelect;

const SUBTASK_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  taskNumber: true,
  estimate: true,
  deadline: true,
  // OGS-312: Ngày làm của chính việc con (không mượn việc cha) + số lần tự dời.
  startDate: true,
  rolloverCount: true,
  description: true,
  updatedAt: true,
  assignee: PERSON,
  // OGS-270: người tạo việc con — cờ hiện nút Xoá.
  reporterId: true,
  workItem: {
    select: {
      id: true,
      title: true,
      taskNumber: true, taskCode: true,
      deadline: true,
      deadlineAt: true,
      workspace: true,
      area: true,
      space: SPACE_SELECT,
      sprint: SPRINT_SELECT,
      customer: CUSTOMER_SELECT,
      crmCustomerLinks: LINKED_CUSTOMER,
      // OGS-309: việc con lấy Nhãn hàng theo việc cha.
      brand: NAMED_SELECT,
      projectGroup: PROJECT_OF,
      parent: { select: { projectGroup: PROJECT_OF } },
    },
  },
} satisfies Prisma.SubtaskSelect;

type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;
type SubtaskRow = Prisma.SubtaskGetPayload<{ select: typeof SUBTASK_SELECT }>;

/**
 * OGS-334: việc người xem đang thấy được ở màn Công việc (phạm vi Của tôi / Team; có quyền "Xem tất cả việc" → cả phạm vi Toàn công ty) —
 * server action lưu thứ tự chỉ nhận việc thuộc tập này.
 */
export function myWorkSeenItemWhere(session: AuthzSession, companyWide: boolean): Prisma.WorkItemWhereInput {
  return companyWide ? { OR: [scopeItemWhere(session, false), scopeItemWhere(session, true)] } : scopeItemWhere(session, false);
}

/** Work item tôi xem được (thành viên space + security level), thuộc 1 space, đã quyết định làm, không phải đề xuất PO chưa duyệt. */
function myReadableItemWhere(session: AuthzSession): Prisma.WorkItemWhereInput {
  return { AND: [readableWorkItemWhere(session), IN_DELIVERY, visibleWorkWhere(), { spaceId: { not: null } }] };
}

/**
 * Phạm vi "Toàn công ty" (OGS-141 — người gọi đã kiểm quyền "Xem tất cả việc"): việc ở MỌI space, kể cả space tôi chưa là thành viên
 * (như Admin hệ thống trước đây); Mức bảo mật vẫn áp (việc có Mức bảo mật chỉ xem ở màn Tất cả việc). Phạm vi khác: như cũ.
 */
function scopeItemWhere(session: AuthzSession, companyWide: boolean): Prisma.WorkItemWhereInput {
  // OGS-148: mọi phạm vi AND lớp chặn HR & FIN — "Toàn công ty" không mở space HR & FIN (chỉ Admin hệ thống + thành viên).
  if (!companyWide) return { AND: [myReadableItemWhere(session), hrFinHiddenWhere(session)] };
  // OGS-174: "Toàn công ty" chỉ gom việc người xem đã được thấy theo bảng quyền V6.3 (vai trò × Không gian) — không mở rộng.
  return {
    AND: [
      securityLevelWhere(session.user.id),
      IN_DELIVERY,
      visibleWorkWhere(),
      { spaceId: { not: null } },
      hrFinHiddenWhere(session),
      workViewWhere(session.user.workScope),
    ],
  };
}

/** Không phải Deal (Deal không thuộc Việc của tôi — OGS-151; tab Deal bỏ ở OGS-187). */
const NOT_DEAL: Prisma.WorkItemWhereInput = { OR: [{ typeId: null }, { workItemType: { name: { not: DEAL_TYPE_NAME } } }] };

/**
 * OGS-187 (spec mục 8 + 9): việc FIN gắn khách (area CLIENTS + workspace finance_legal) chỉ CEO / Admin và Finance thấy ở màn Việc của
 * tôi — Commercial thấy dòng khách nhưng việc FIN của khách không hiện, không đếm. Giữ việc người xem chính là người làm (việc của mình).
 * Không đổi luật xem chung OGS-174 (màn khác vẫn theo luật đó).
 */
function finClientHiddenWhere(session: AuthzSession): Prisma.WorkItemWhereInput {
  const scope = session.user.workScope;
  if (scope.kind === "all" || scope.groups.includes("finance")) return {};
  return {
    OR: [
      { area: null },
      { workspace: null },
      { NOT: { area: "CLIENTS", workspace: "finance_legal" } },
      { assigneeId: session.user.id },
    ],
  };
}

function warnCapped(what: string, cap: number) {
  console.warn(`[my-work] ${what} vượt trần ${cap} — chỉ dùng ${cap} dòng đầu`);
}

/** Cắt về `cap` dòng (đã lấy cap + 1 để biết có vượt không). */
function capRows<T>(rows: T[], cap: number, what: string): { rows: T[]; capped: boolean } {
  if (rows.length <= cap) return { rows, capped: false };
  warnCapped(what, cap);
  return { rows: rows.slice(0, cap), capped: true };
}

/**
 * Phạm vi tải: `assignees` = người được giao (Của tôi: [tôi]; Team: thành viên team; "all" = Toàn công ty — mọi việc đọc được).
 * Người gọi đã kiểm quyền phạm vi. OGS-179: không kèm việc chờ tôi duyệt (đã chuyển sang nút "Chờ tôi duyệt").
 */
export interface MyWorkQuery {
  scope: MyWorkScope;
  assignees: readonly string[] | "all";
  /** Toàn công ty (OGS-141): đọc việc ở mọi space, không chỉ space tôi là thành viên — người gọi đã kiểm quyền. */
  companyWide?: boolean;
  /** OGS-173: kế hoạch — chế độ + ngày mốc (giờ VN). Thiếu → Ngày của hôm nay. */
  plan?: { view: PlanView; from: Ymd } | null;
}

const ORDER_BY_DEADLINE = [{ deadline: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }, { id: "asc" }] as const;

/** Cột @db.Date so với ngày lịch "YYYY-MM-DD". */
const dbDay = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);

/**
 * Các "cửa sổ" ngày của kế hoạch (OGS-173) — tập RỘNG hơn khoảng đang xem; my-work-plan-model.ts lọc đúng luật ở sau:
 * hạn trong khoảng (mọi trạng thái) · đã đóng, cập nhật cuối trong khoảng (≈ ngày hoàn thành) · chưa xong hạn 7 ngày tới (cột phải) ·
 * Ngày của hôm nay: chưa xong đã quá hạn · chưa xong chưa có hạn (nhóm "Chưa có hạn" — OGS-318: mọi chế độ, khối "Chưa có ngày" của
 * trang Công việc V3) · OGS-318: chưa xong có Ngày làm trong khoảng (V3 xếp việc theo Ngày làm; luật hiện ở my-work-v3-model.ts).
 */
interface PlanWindows {
  range: { start: Ymd; end: Ymd };
  /** OGS-349: kỳ có hôm nay → tải thêm việc đang mở có Ngày làm trước kỳ (V3 coi Ngày làm cũ là hôm nay). */
  oldWorkDate: boolean;
  closedFrom: Date;
  closedTo: Date;
  today: Ymd;
  overdue: boolean;
  noDeadline: boolean;
  /** OGS-278: Ngày của hôm nay — thêm mọi việc chưa xong + việc đóng từ `listClosedFrom` (danh sách điện thoại). */
  list: boolean;
  listClosedFrom: Date;
}

function planWindows(plan: NonNullable<MyWorkQuery["plan"]>, today: Ymd): PlanWindows {
  const range = planRange(plan.view, plan.from);
  const { from, to } = rangeInstants(range);
  return {
    range,
    oldWorkDate: range.start <= today && today <= range.end,
    closedFrom: from,
    closedTo: to,
    today,
    overdue: plan.view === "day" && range.start === today,
    // OGS-318: mọi chế độ (Tuần / Tháng cũng có khối "Chưa có ngày"). Kế hoạch cũ / GET /api/v1/tasks vẫn chỉ xếp nhóm này ở Ngày.
    noDeadline: true,
    list: plan.view === "day" && range.start === today,
    listClosedFrom: vnInstant(addDays(today, -LIST_CLOSED_DAYS), 0),
  };
}

/** Điều kiện hạn theo cửa sổ — `deadline` là cột hạn (việc: của chính nó; subtask: của nó hoặc mượn việc cha). */
function deadlineWindows(w: PlanWindows): Prisma.DateTimeNullableFilter[] {
  return [{ gte: dbDay(w.range.start), lte: dbDay(w.range.end) }];
}

function openWindows(w: PlanWindows): Prisma.DateTimeNullableFilter[] {
  const out: Prisma.DateTimeNullableFilter[] = [{ gte: dbDay(w.today), lte: dbDay(addDays(w.today, UPCOMING_DAYS)) }];
  if (w.overdue) out.push({ lt: dbDay(w.today) });
  return out;
}

const CLOSED_IN = { in: [...CLOSED_STATUSES] };

/** Ngày làm trong khoảng; OGS-349: kỳ có hôm nay → mọi Ngày làm tới hết kỳ (gồm Ngày làm cũ). */
function workDateWindow(w: PlanWindows): Prisma.DateTimeNullableFilter {
  return w.oldWorkDate ? { lte: dbDay(w.range.end) } : { gte: dbDay(w.range.start), lte: dbDay(w.range.end) };
}

/** OGS-349: có dòng lịch sử đổi sang trạng thái đóng trong khoảng (ngày đóng thật — sửa việc sau khi đóng không làm mất việc khỏi kỳ). */
function closedActivityIn(w: PlanWindows) {
  return { some: { field: STATUS_FIELD, newValue: { in: [...CLOSED_STATUSES] as string[] }, createdAt: { gte: w.closedFrom, lt: w.closedTo } } };
}

function itemWindowWhere(w: PlanWindows): Prisma.WorkItemWhereInput {
  const or: Prisma.WorkItemWhereInput[] = [
    ...deadlineWindows(w).map((deadline) => ({ deadline })),
    ...openWindows(w).map((deadline) => ({ status: OPEN, deadline })),
    { status: CLOSED_IN, updatedAt: { gte: w.closedFrom, lt: w.closedTo } },
    { status: CLOSED_IN, activities: closedActivityIn(w) },
  ];
  if (w.noDeadline) or.push({ status: OPEN, deadline: null });
  // OGS-318: việc chưa xong có Ngày làm trong khoảng (hạn ở ngoài khoảng). OGS-349: kỳ có hôm nay → cả Ngày làm cũ.
  or.push({ status: OPEN, startDate: workDateWindow(w) });
  if (w.list) or.push({ status: OPEN }, { status: CLOSED_IN, updatedAt: { gte: w.listClosedFrom } });
  return { OR: or };
}

/** Subtask chưa đặt hạn riêng thì mượn hạn việc cha (như danh sách cũ). */
function subtaskWindowWhere(w: PlanWindows): Prisma.SubtaskWhereInput {
  const byDeadline = (deadline: Prisma.DateTimeNullableFilter): Prisma.SubtaskWhereInput => ({
    OR: [{ deadline }, { deadline: null, workItem: { deadline } }],
  });
  const or: Prisma.SubtaskWhereInput[] = [
    ...deadlineWindows(w).map(byDeadline),
    ...openWindows(w).map((deadline) => ({ AND: [{ status: OPEN }, byDeadline(deadline)] })),
    { status: CLOSED_IN, updatedAt: { gte: w.closedFrom, lt: w.closedTo } },
    { status: CLOSED_IN, activities: closedActivityIn(w) },
  ];
  if (w.noDeadline) or.push({ status: OPEN, deadline: null, workItem: { deadline: null } });
  or.push({ status: OPEN, startDate: workDateWindow(w) });
  if (w.list) or.push({ status: OPEN }, { status: CLOSED_IN, updatedAt: { gte: w.listClosedFrom } });
  return { OR: or };
}

/**
 * Việc của kế hoạch theo phạm vi (chưa xét cửa sổ ngày): quyền xem + không Epic / Deal + người + ẩn việc FIN gắn khách.
 * OGS-179: việc chờ tôi duyệt (Người duyệt = tôi) không trộn vào lịch / ô Chưa xong.
 * OGS-239: "Của tôi" = Người làm là tôi HOẶC Người tạo là tôi, mọi trạng thái (luật chung — my-work-created-model.ts); Team / Toàn công ty =
 * người được giao trong phạm vi. Mọi màn (Việc của tôi, chấm lịch nhỏ, Lịch, GET /api/v1/tasks) đi qua hàm này.
 */
function planItemBaseWhere(session: AuthzSession, query: MyWorkQuery): Prisma.WorkItemWhereInput[] {
  return [
    scopeItemWhere(session, query.companyWide === true),
    NOT_EPIC,
    NOT_DEAL,
    scopePeopleWhere(query.scope, session.user.id, query.assignees),
    finClientHiddenWhere(session),
  ];
}

/** Subtask của kế hoạch theo phạm vi: việc cha đọc được + người (cùng luật chung); việc cha FIN gắn khách chỉ khi subtask là của mình. */
function planSubtaskBaseWhere(session: AuthzSession, query: MyWorkQuery): Prisma.SubtaskWhereInput[] {
  return [
    { workItem: scopeItemWhere(session, query.companyWide === true) },
    scopePeopleWhere(query.scope, session.user.id, query.assignees),
    { OR: [{ workItem: finClientHiddenWhere(session) }, { assigneeId: session.user.id }] },
  ];
}

/**
 * OGS-316 (Workload theo PIC): việc chính theo phạm vi — CÙNG quyền xem với danh sách Việc của tôi ở phạm vi đó (scopeItemWhere), không
 * Epic / Deal, ẩn việc FIN gắn khách như màn này. Người gọi (src/lib/workload-server.ts) thêm điều kiện PIC + trạng thái.
 */
export function workloadItemBaseWhere(session: AuthzSession, companyWide: boolean): Prisma.WorkItemWhereInput[] {
  return [scopeItemWhere(session, companyWide), NOT_EPIC, NOT_DEAL, finClientHiddenWhere(session)];
}

function findPlanItems(session: AuthzSession, query: MyWorkQuery, w: PlanWindows) {
  return db.workItem.findMany({
    where: { AND: [...planItemBaseWhere(session, query), itemWindowWhere(w)] },
    select: ITEM_SELECT,
    orderBy: [...ORDER_BY_DEADLINE],
    take: PLAN_SAFETY_CAP + 1,
  });
}

// Subtask của Deal vẫn ở tab Việc của tôi (OGS-151): đó là việc của người (vd gọi khách), bấm mở panel việc như subtask khác;
// tab Deal chỉ liệt kê chính Deal, bỏ ở đây thì người được giao subtask (không phụ trách Deal) mất việc.
function findPlanSubtasks(session: AuthzSession, query: MyWorkQuery, w: PlanWindows) {
  return db.subtask.findMany({
    where: { AND: [...planSubtaskBaseWhere(session, query), subtaskWindowWhere(w)] },
    select: SUBTASK_SELECT,
    orderBy: [...ORDER_BY_DEADLINE],
    take: PLAN_SAFETY_CAP + 1,
  });
}

// ---------- Không gian người xem thấy (OGS-187) ----------

/**
 * Dòng Không gian theo bảng quyền V6.3 — OGS-243 (Anna chốt 24/12): đúng 4 Không gian Khách hàng · Tài chính · Nhân sự · OS theo vai trò
 * người xem (không còn dòng riêng từng khách → không cần đọc danh sách khách).
 */
async function findMySpaces(session: AuthzSession): Promise<MyWorkSpaceRow[]> {
  return spaceRowsFor(spaceAudienceOf(session.user.workScope));
}

// ---------- AI cần tôi xử lý ----------

/** Việc agent cần chính tôi xử lý — đúng dữ liệu trang "Chờ tôi" (loadWaiting, không thêm luật). */
async function findMyAiWork(session: AuthzSession): Promise<MyWorkAiEntry[]> {
  const data = await loadWaiting(session);
  return aiEntriesOf({
    codeReview: data.codeReview,
    humanSteps: data.humanSteps,
    needsHuman: data.needsHuman,
    proposals: data.planProposals.map((g) => ({ ...g, href: planReviewHref(g.spaceId, g.projectId) })),
  });
}

const named = (value: MyWorkNamed | null | undefined): MyWorkNamed | null => (value ? { id: value.id, name: value.name } : null);
const customerRef = (value: MyWorkCustomer | null | undefined): MyWorkCustomer | null =>
  value ? { id: value.id, name: value.name, code: value.code ?? null } : null;

// ---------- Khối kế tiếp ----------

const NEXT_BLOCK_SELECT = {
  startAt: true,
  endAt: true,
  spaceId: true,
  workItemId: true,
  subtaskId: true,
  user: PERSON,
  workItem: { select: { spaceId: true } },
  subtask: { select: { workItem: { select: { spaceId: true } } } },
} satisfies Prisma.TimeBlockSelect;

type NextBlockRow = Prisma.TimeBlockGetPayload<{ select: typeof NEXT_BLOCK_SELECT }>;

interface NextBlocks {
  items: Map<string, MyWorkNextBlock>;
  subtasks: Map<string, MyWorkNextBlock>;
}

/** Khối thuộc space của chính việc (subtask: space của việc cha) — cùng luật với số liệu thời gian. */
const inTaskSpace = (row: NextBlockRow) => row.spaceId === (row.subtask?.workItem.spaceId ?? row.workItem?.spaceId);

const toNextBlock = (row: NextBlockRow): MyWorkNextBlock => ({
  startAt: row.startAt.toISOString(),
  endAt: row.endAt.toISOString(),
  user: row.user,
});

/**
 * Khối sớm nhất chưa kết thúc (đang diễn ra hoặc sắp tới) của mỗi việc — mọi người, như Calendar. Work item gồm cả khối
 * gắn subtask của nó. Bỏ khối gắn việc tôi không được xem (security level của việc gắn + việc cha của subtask).
 */
async function findNextBlocks(viewerId: string, itemIds: string[], subtaskIds: string[], now: Date): Promise<NextBlocks> {
  const result: NextBlocks = { items: new Map(), subtasks: new Map() };
  if (itemIds.length === 0 && subtaskIds.length === 0) return result;
  const visible = visibleWorkItemWhere(viewerId);
  const rows = await db.timeBlock.findMany({
    where: {
      endAt: { gt: now },
      OR: [{ workItemId: { in: itemIds } }, { subtaskId: { in: subtaskIds } }],
      AND: [
        { OR: [{ workItemId: null }, { workItem: visible }] },
        { OR: [{ subtaskId: null }, { subtask: { workItem: visible } }] },
      ],
    },
    select: NEXT_BLOCK_SELECT,
    orderBy: [{ startAt: "asc" }, { endAt: "asc" }, { id: "asc" }],
    take: NEXT_BLOCK_CAP + 1,
  });
  const { rows: kept } = capRows(rows, NEXT_BLOCK_CAP, "khối chưa kết thúc");
  const wantedItems = new Set(itemIds);
  const wantedSubtasks = new Set(subtaskIds);
  for (const row of kept) {
    if (!inTaskSpace(row)) continue;
    if (row.workItemId && wantedItems.has(row.workItemId) && !result.items.has(row.workItemId)) {
      result.items.set(row.workItemId, toNextBlock(row));
    }
    if (row.subtaskId && wantedSubtasks.has(row.subtaskId) && !result.subtasks.has(row.subtaskId)) {
      result.subtasks.set(row.subtaskId, toNextBlock(row));
    }
  }
  return result;
}

// ---------- Giờ đã làm tuần này ----------

/** Phút đã làm (phần đã diễn ra) trên lịch của tôi từ T2 00:00 tuần này tới `now`, ở các space tôi xem được. */
async function findWeekSpentMinutes(session: AuthzSession, weekStart: Date, now: Date): Promise<number> {
  const rows = await db.timeBlock.findMany({
    where: { AND: [readableSpaceWhere(session), { userId: session.user.id, startAt: { gte: weekStart, lt: now } }] },
    select: { startAt: true, endAt: true },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: WEEK_BLOCK_CAP + 1,
  });
  const { rows: kept } = capRows(rows, WEEK_BLOCK_CAP, "khối của tôi trong tuần");
  const seconds = kept.reduce((sum, row) => sum + splitBlockSeconds(row.startAt, row.endAt, now).spentSeconds, 0);
  return Math.floor(seconds / SECONDS_PER_MINUTE);
}

// ---------- Vừa hoàn thành ----------

async function findRecentlyDone(session: AuthzSession): Promise<MyWorkDoneEntry[]> {
  const userId = session.user.id;
  const [items, subtasks] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [myReadableItemWhere(session), NOT_EPIC, NOT_DEAL, { assigneeId: userId, status: "DONE" }] },
      select: { id: true, title: true, taskNumber: true, taskCode: true, updatedAt: true, space: SPACE_SELECT, workItemType: { select: { name: true } } },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: DONE_LIMIT,
    }),
    db.subtask.findMany({
      where: { assigneeId: userId, status: "DONE", workItem: myReadableItemWhere(session) },
      select: {
        id: true,
        title: true,
        taskNumber: true,
        updatedAt: true,
        workItem: {
          select: { id: true, title: true, taskNumber: true, taskCode: true, space: SPACE_SELECT, workItemType: { select: { name: true } } },
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: DONE_LIMIT,
    }),
  ]);
  const done: MyWorkDoneEntry[] = [
    ...items.flatMap((row): MyWorkDoneEntry[] =>
      row.space
        ? [{
            kind: "item",
            id: row.id,
            key: itemKey(row),
            title: row.title,
            space: row.space,
            parent: null,
            workItemId: row.id,
            typeName: row.workItemType?.name ?? null,
            doneAt: row.updatedAt.toISOString(),
          }]
        : [],
    ),
    ...subtasks.flatMap((row): MyWorkDoneEntry[] => {
      const parent = row.workItem;
      if (!parent.space) return [];
      return [{
        kind: "subtask",
        id: row.id,
        key: itemKey(parent),
        title: row.title,
        space: parent.space,
        parent: { id: parent.id, key: itemKey(parent), title: parent.title },
        workItemId: parent.id,
        typeName: parent.workItemType?.name ?? null,
        doneAt: row.updatedAt.toISOString(),
      }];
    }),
  ];
  return done.sort((a, b) => (a.doneAt === b.doneAt ? 0 : a.doneAt < b.doneAt ? 1 : -1)).slice(0, DONE_LIMIT);
}

// ---------- Ghép dữ liệu ----------

/** Ước lượng − Đã làm: phần còn lại (không âm) + phần vượt. */
function timeFields(estimate: number | null, minutes: CalendarMinutes | undefined) {
  const { spentMinutes, upcomingMinutes } = minutes ?? NO_MINUTES;
  const estimateMinutes = estimate !== null && Number.isFinite(estimate) && estimate > 0 ? Math.round(estimate * MINUTES_PER_HOUR) : null;
  const diff = estimateMinutes === null ? null : estimateMinutes - spentMinutes;
  return {
    estimate: estimateMinutes === null ? null : estimate,
    spentMinutes,
    upcomingMinutes,
    remainingMinutes: diff === null ? null : Math.max(0, diff),
    overrunMinutes: diff !== null && diff < 0 ? -diff : 0,
  };
}

interface Extras {
  /** OGS-349: lúc đổi sang trạng thái đóng hiện tại (lịch sử việc) — thiếu → lần sửa cuối. */
  closedAt: ClosedAtMaps;
  /** OGS-349: id bot AI (việc của Agent không theo luồng Trình). */
  agentIds: ReadonlySet<string>;
  minutes: Awaited<ReturnType<typeof findTaskMinutesAcrossSpaces>>;
  checklists: Map<string, CalendarChecklistCount>;
  next: NextBlocks;
  /** Dòng nào hiện nhãn "Mình tạo" (theo phạm vi + người xem). */
  createdForOthers: (row: ItemRow) => boolean;
  /** OGS-270: id việc / việc con người xem đã lưu trữ. */
  archived: { items: Set<string>; subtasks: Set<string> };
  /** OGS-270: id việc / việc con được hiện nút Xoá ở màn Việc của tôi. */
  deletable: { items: Set<string>; subtasks: Set<string> };
}

const NO_CHECKLIST: CalendarChecklistCount = { done: 0, total: 0 };

function toItemEntry(row: ItemRow, extras: Extras): MyWorkItemEntry | null {
  if (!row.space) return null;
  return {
    kind: "item",
    id: row.id,
    key: itemKey(row),
    title: row.title,
    status: row.status,
    priority: row.priority,
    type: row.workItemType,
    space: { id: row.space.id, key: row.space.key, name: row.space.name },
    sprint: row.sprint,
    epic: row.parent ? { id: row.parent.id, key: itemKey(row.parent), title: row.parent.title } : null,
    // Dự án qua Epic cha; việc là Epic gắn dự án thì lấy thẳng.
    project: named(row.projectGroup?.project ?? row.parent?.projectGroup?.project),
    customer: customerRef(row.customer ?? row.crmCustomerLinks[0]?.customer),
    brand: named(row.brand),
    assignee: named(row.assignee),
    workspace: row.workspace,
    area: row.area,
    note: noteForSearch(row.description),
    closedAt: closedAtOf(row, extras.closedAt.items),
    deadline: row.deadline ? dateOnly(row.deadline) : null,
    deadlineTime: dueTimeOf(row.deadlineAt),
    deadlineFromParent: false,
    startDate: row.startDate ? dateOnly(row.startDate) : null,
    rolloverCount: row.rolloverCount,
    checklist: extras.checklists.get(row.id) ?? NO_CHECKLIST,
    ...timeFields(row.estimate, extras.minutes.items.get(row.id)),
    nextBlock: extras.next.items.get(row.id) ?? null,
    workItemId: row.id,
    workStage: stageOfRow(row),
    isPrivate: row.isPrivate,
    createdByMe: extras.createdForOthers(row),
    waiting: waitingOfRow(row),
    archived: extras.archived.items.has(row.id),
    canDelete: extras.deletable.items.has(row.id),
    needsApproval: kanbanNeedsApproval({
      status: row.status,
      reviewerId: row.reviewerId,
      approverId: row.approverId,
      hrFin: isHrFinSpaceType(row.space.type),
      assigneeIsAgent: !!row.assignee && extras.agentIds.has(row.assignee.id),
    }),
  };
}

function toSubtaskEntry(row: SubtaskRow, extras: Extras): MyWorkSubtaskEntry | null {
  const parent = row.workItem;
  if (!parent.space) return null;
  const deadline = row.deadline ?? parent.deadline;
  return {
    kind: "subtask",
    id: row.id,
    key: itemKey(parent),
    title: row.title,
    status: row.status,
    priority: row.priority,
    space: parent.space,
    sprint: parent.sprint,
    parent: { id: parent.id, key: itemKey(parent), title: parent.title },
    project: named(parent.projectGroup?.project ?? parent.parent?.projectGroup?.project),
    customer: customerRef(parent.customer ?? parent.crmCustomerLinks[0]?.customer),
    brand: named(parent.brand),
    assignee: named(row.assignee),
    workspace: parent.workspace,
    area: parent.area,
    note: noteForSearch(row.description),
    closedAt: closedAtOf(row, extras.closedAt.subtasks),
    deadline: deadline ? dateOnly(deadline) : null,
    // Subtask chỉ có ngày; mượn hạn việc cha thì mượn cả giờ (OGS-152).
    deadlineTime: row.deadline === null ? dueTimeOf(parent.deadlineAt) : null,
    deadlineFromParent: row.deadline === null && parent.deadline !== null,
    startDate: row.startDate ? dateOnly(row.startDate) : null,
    rolloverCount: row.rolloverCount,
    ...timeFields(row.estimate, extras.minutes.subtasks.get(row.id)),
    nextBlock: extras.next.subtasks.get(row.id) ?? null,
    workItemId: parent.id,
    archived: extras.archived.subtasks.has(row.id),
    canDelete: extras.deletable.subtasks.has(row.id),
  };
}

// ---------- OGS-349: ngày đóng theo lịch sử việc ----------

/** Trường lịch sử ghi đổi trạng thái (task_activity / subtask_activity). */
const STATUS_FIELD = "status";

interface ClosedAtMaps {
  /** id → (trạng thái đóng → lần gần nhất đổi sang trạng thái đó). */
  items: Map<string, Map<string, Date>>;
  subtasks: Map<string, Map<string, Date>>;
}

/** Lần gần nhất mỗi việc / việc con đã đóng được đổi sang Hoàn thành / Đã hủy (1 truy vấn mỗi loại, chỉ việc đang đóng). */
async function findClosedAt(itemIds: string[], subtaskIds: string[]): Promise<ClosedAtMaps> {
  const closed = [...CLOSED_STATUSES] as string[];
  const [items, subtasks] = await Promise.all([
    itemIds.length > 0
      ? db.taskActivity.findMany({
          where: { workItemId: { in: itemIds }, field: STATUS_FIELD, newValue: { in: closed } },
          select: { workItemId: true, newValue: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          distinct: ["workItemId", "newValue"],
        })
      : [],
    subtaskIds.length > 0
      ? db.subtaskActivity.findMany({
          where: { subtaskId: { in: subtaskIds }, field: STATUS_FIELD, newValue: { in: closed } },
          select: { subtaskId: true, newValue: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          distinct: ["subtaskId", "newValue"],
        })
      : [],
  ]);
  const put = (map: Map<string, Map<string, Date>>, id: string, status: string | null, at: Date) => {
    if (!status) return;
    const byStatus = map.get(id) ?? new Map<string, Date>();
    if (!byStatus.has(status)) byStatus.set(status, at);
    map.set(id, byStatus);
  };
  const out: ClosedAtMaps = { items: new Map(), subtasks: new Map() };
  for (const row of items) put(out.items, row.workItemId, row.newValue, row.createdAt);
  for (const row of subtasks) put(out.subtasks, row.subtaskId, row.newValue, row.createdAt);
  return out;
}

/** Ngày đóng (ISO): lúc đổi sang trạng thái đóng hiện tại; không có lịch sử → lần sửa cuối. Việc đang mở → null. */
function closedAtOf(row: { id: string; status: string; updatedAt: Date }, map: Map<string, Map<string, Date>>): string | null {
  if (!isClosedStatus(row.status)) return null;
  return (map.get(row.id)?.get(row.status) ?? row.updatedAt).toISOString();
}

/** Dòng việc / subtask → MyWorkEntry kèm phút đã làm / sắp tới, checklist, khối kế tiếp (số truy vấn cố định). */
async function shapeEntries(
  session: AuthzSession,
  scope: MyWorkScope,
  itemRows: ItemRow[],
  subtaskRows: SubtaskRow[],
  now: Date,
): Promise<MyWorkEntry[]> {
  const itemIds = itemRows.map((row) => row.id);
  const subtaskIds = subtaskRows.map((row) => row.id);
  const closedItemIds = itemRows.filter((row) => isClosedStatus(row.status)).map((row) => row.id);
  const closedSubtaskIds = subtaskRows.filter((row) => isClosedStatus(row.status)).map((row) => row.id);
  const [minutes, checklists, next, archived, deletable, closedAt, agentIds] = await Promise.all([
    findTaskMinutesAcrossSpaces(session.user.id, { itemIds, subtaskIds }, now),
    findChecklistCounts(itemIds),
    findNextBlocks(session.user.id, itemIds, subtaskIds, now),
    findArchivedIds(session.user.id, itemIds, subtaskIds),
    findDeleteFlags(
      session,
      itemRows.flatMap((row) =>
        row.space
          ? [{ id: row.id, spaceId: row.space.id, reporterId: row.reporterId, assigneeId: row.assignee?.id ?? null, typeName: row.workItemType?.name ?? null, area: row.area }]
          : [],
      ),
      subtaskRows.flatMap((row) =>
        row.workItem.space
          ? [{ id: row.id, spaceId: row.workItem.space.id, reporterId: row.reporterId, assigneeId: row.assignee?.id ?? null, area: row.workItem.area }]
          : [],
      ),
    ),
    findClosedAt(closedItemIds, closedSubtaskIds),
    getAgentUserIds(),
  ]);
  const createdForOthers = (row: ItemRow) =>
    isCreatedForOthers(scope, session.user.id, { reporterId: row.reporterId, assigneeId: row.assignee?.id ?? null });
  const extras: Extras = { closedAt, agentIds, minutes, checklists, next, createdForOthers, archived, deletable };
  return [
    ...itemRows.flatMap((row) => toItemEntry(row, extras) ?? []),
    ...subtaskRows.flatMap((row) => toSubtaskEntry(row, extras) ?? []),
  ];
}

/**
 * OGS-208 — Việc / Việc con CÓ HẠN trong [start, end] (giờ VN, mọi trạng thái) cho trang Lịch: cùng phạm vi / quyền xem (OGS-174) / bản ghi
 * với kế hoạch màn Công việc (planItemBaseWhere / planSubtaskBaseWhere) — subtask chưa đặt hạn mượn hạn việc cha. Không tạo bản sao.
 */
export async function loadMyWorkByDeadline(
  session: AuthzSession,
  query: MyWorkQuery,
  range: { start: Ymd; end: Ymd },
  now: Date = new Date(),
): Promise<{ entries: MyWorkEntry[]; capped: boolean }> {
  const deadline = { gte: dbDay(range.start), lte: dbDay(range.end) };
  const [items, subtasks] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [...planItemBaseWhere(session, query), { deadline }] },
      select: ITEM_SELECT,
      orderBy: [...ORDER_BY_DEADLINE],
      take: PLAN_SAFETY_CAP + 1,
    }),
    db.subtask.findMany({
      where: { AND: [...planSubtaskBaseWhere(session, query), { OR: [{ deadline }, { deadline: null, workItem: { deadline } }] }] },
      select: SUBTASK_SELECT,
      orderBy: [...ORDER_BY_DEADLINE],
      take: PLAN_SAFETY_CAP + 1,
    }),
  ]);
  const itemResult = capRows(items, PLAN_SAFETY_CAP, "việc trên Lịch");
  const subtaskResult = capRows(subtasks, PLAN_SAFETY_CAP, "subtask trên Lịch");
  return {
    entries: await shapeEntries(session, query.scope, itemResult.rows, subtaskResult.rows, now),
    capped: itemResult.capped || subtaskResult.capped,
  };
}

/**
 * Dữ liệu trang "Việc của tôi" của người đăng nhập (`session` từ requireAuth). Số truy vấn cố định — không N+1:
 * việc mở + subtask mở + Deal của tôi (+ tab AI) → (phút theo khối · checklist · khối kế tiếp) song song; giờ tuần này
 * + vừa xong song song.
 */
export async function loadMyWork(session: AuthzSession, query: MyWorkQuery, now: Date = new Date()): Promise<MyWorkData> {
  const today = vnToday(now);
  const weekStart = calendarWeekStart(today);
  const plan = query.plan ?? { view: "day" as const, from: today };
  const windows = planWindows(plan, today);
  const [itemResult, subtaskResult, weekSpentMinutes, recentlyDone, spaces, ai, sort] = await Promise.all([
    findPlanItems(session, query, windows).then((rows) => capRows(rows, PLAN_SAFETY_CAP, "việc trong kế hoạch")),
    findPlanSubtasks(session, query, windows).then((rows) => capRows(rows, PLAN_SAFETY_CAP, "subtask trong kế hoạch")),
    findWeekSpentMinutes(session, vnInstant(weekStart, 0), now),
    findRecentlyDone(session),
    findMySpaces(session),
    hasAiSection(session.user) ? findMyAiWork(session) : Promise.resolve(null),
    findMyWorkSort(session.user.id),
  ]);
  // OGS-334: thứ tự "Tự xếp" riêng của người xem cho các việc đang tải (việc đã xoá / mất quyền xem không có trong danh sách → bỏ qua).
  const [entries, myOrder] = await Promise.all([
    shapeEntries(session, query.scope, itemResult.rows, subtaskResult.rows, now),
    findMyOrder(session.user.id, itemResult.rows.map((row) => row.id), subtaskResult.rows.map((row) => row.id)),
  ]);
  return {
    scope: query.scope,
    viewerId: session.user.id,
    today,
    weekStart,
    loadedAt: now.toISOString(),
    entries,
    weekSpentMinutes,
    recentlyDone,
    capped: itemResult.capped || subtaskResult.capped,
    ai,
    spaces,
    plan,
    sort,
    myOrder,
  };
}

/**
 * OGS-342 — link "Lọc từ CEO" (Tab 5 Hiệu suất công việc → trang Công việc): đúng các việc chính `itemIds` (tab đã chọn bằng hàm lọc chung),
 * giữ thứ tự `itemIds`. Trang Công việc vẫn áp quyền của chính nó: việc người xem thấy ở màn này (myWorkSeenItemWhere — Của tôi / Team;
 * có quyền "Xem tất cả việc" → cả Toàn công ty), không Epic / Deal, ẩn việc FIN gắn khách như màn này. Không kèm việc con.
 */
export async function loadMyWorkForItemIds(
  session: AuthzSession,
  query: MyWorkQuery,
  itemIds: readonly string[],
  now: Date = new Date(),
): Promise<MyWorkData> {
  const today = vnToday(now);
  const weekStart = calendarWeekStart(today);
  const ids = itemIds.slice(0, PLAN_SAFETY_CAP);
  const [rows, weekSpentMinutes, recentlyDone, spaces, ai, sort] = await Promise.all([
    ids.length === 0
      ? Promise.resolve([] as ItemRow[])
      : db.workItem.findMany({
          where: { AND: [myWorkSeenItemWhere(session, query.companyWide === true), NOT_EPIC, NOT_DEAL, finClientHiddenWhere(session), { id: { in: ids } }] },
          select: ITEM_SELECT,
        }),
    findWeekSpentMinutes(session, vnInstant(weekStart, 0), now),
    findRecentlyDone(session),
    findMySpaces(session),
    hasAiSection(session.user) ? findMyAiWork(session) : Promise.resolve(null),
    findMyWorkSort(session.user.id),
  ]);
  const rank = new Map(ids.map((id, i) => [id, i]));
  const ordered = [...rows].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  const [entries, myOrder] = await Promise.all([
    shapeEntries(session, query.scope, ordered, [], now),
    findMyOrder(session.user.id, ordered.map((row) => row.id), []),
  ]);
  return {
    scope: query.scope,
    viewerId: session.user.id,
    today,
    weekStart,
    loadedAt: now.toISOString(),
    entries,
    weekSpentMinutes,
    recentlyDone,
    capped: itemIds.length > PLAN_SAFETY_CAP,
    ai,
    spaces,
    plan: query.plan ?? { view: "day", from: today },
    sort,
    myOrder,
  };
}

/**
 * OGS-360 — Client Studio · tab Công việc: dòng việc V3 (cùng kiểu MyWorkEntry — Kanban, chi tiết, ô tick dùng chung) của đúng các việc chính
 * `itemIds` (nơi gọi đã chọn theo khách + khối việc + kỳ — src/lib/crm/clients-work-server.ts), giữ thứ tự `itemIds`, kèm việc con của chúng.
 * Vẫn AND readableWorkItemWhere (quyền xem chung). Không trộn vào màn Công việc V3.
 */
export async function loadWorkEntriesForItemIds(
  session: AuthzSession,
  itemIds: readonly string[],
  now: Date = new Date(),
): Promise<{ items: MyWorkItemEntry[]; subtasks: MyWorkSubtaskEntry[] }> {
  if (itemIds.length === 0) return { items: [], subtasks: [] };
  const ids = [...itemIds];
  const [rows, subRows] = await Promise.all([
    db.workItem.findMany({ where: { AND: [readableWorkItemWhere(session), { id: { in: ids } }] }, select: ITEM_SELECT }),
    db.subtask.findMany({
      where: { workItemId: { in: ids }, workItem: readableWorkItemWhere(session) },
      select: SUBTASK_SELECT,
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  const rank = new Map(ids.map((id, i) => [id, i]));
  const ordered = [...rows].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  const entries = await shapeEntries(session, "company", ordered, subRows, now);
  return {
    items: entries.filter((e): e is MyWorkItemEntry => e.kind === "item"),
    subtasks: entries.filter((e): e is MyWorkSubtaskEntry => e.kind === "subtask"),
  };
}

// ---------- Chấm lịch nhỏ (OGS-187) ----------

const MARK_CUSTOMER = { select: { id: true } } as const;
/** Mã space: việc OS cũ ở space People (PEP) chấm vào Nhân sự (OGS-243 — spaceKeyOf). */
const MARK_SPACE = { select: { key: true } } as const;
const MARK_LINKED = { select: { customer: MARK_CUSTOMER }, orderBy: { createdAt: "asc" }, take: 1 } as const;

/**
 * Ngày trong tháng chứa `month` có ít nhất 1 việc người xem thấy (mọi trạng thái — cùng luật xếp ngày với lưới Lịch V3 `v3DayOf`: hạn
 * trong tháng → ngày hạn; đã đóng → ngày hoàn thành; chưa xong có Ngày làm trong tháng → Ngày làm, Ngày làm cũ → hôm nay — OGS-350), kèm
 * khoá Không gian của các việc ngày đó để client lọc theo Không gian đang chọn. Cùng phạm vi / quyền với kế hoạch (planItemBaseWhere).
 * Không theo từ khoá tìm.
 */
export async function loadMyTaskDayMarks(session: AuthzSession, query: MyWorkQuery, month: Ymd, now: Date = new Date()): Promise<MyTaskDayMarks> {
  const start = monthStart(month);
  const range = planRange("month", start);
  const { from, to } = rangeInstants(range);
  const inMonth = { gte: dbDay(range.start), lte: dbDay(range.end) };
  const closedInMonth = { status: CLOSED_IN, updatedAt: { gte: from, lt: to } };
  const today = vnToday(now);
  // OGS-350: việc chưa xong xếp theo Ngày làm (tạo từ ô ngày của Lịch — Hạn trống). Tháng có hôm nay → cả Ngày làm cũ (xếp vào hôm nay).
  const todayInMonth = today >= range.start && today <= range.end;
  const workInMonth = { status: OPEN, startDate: todayInMonth ? { lte: dbDay(range.end) } : inMonth };
  const [items, subtasks] = await Promise.all([
    db.workItem.findMany({
      where: { AND: [...planItemBaseWhere(session, query), { OR: [{ deadline: inMonth }, closedInMonth, workInMonth] }] },
      select: {
        status: true,
        deadline: true,
        startDate: true,
        updatedAt: true,
        workspace: true,
        area: true,
        space: MARK_SPACE,
        customer: MARK_CUSTOMER,
        crmCustomerLinks: MARK_LINKED,
      },
      orderBy: [{ id: "asc" }],
      take: DAY_MARK_CAP + 1,
    }),
    db.subtask.findMany({
      where: {
        AND: [
          ...planSubtaskBaseWhere(session, query),
          { OR: [{ deadline: inMonth }, { deadline: null, workItem: { deadline: inMonth } }, closedInMonth, workInMonth] },
        ],
      },
      select: {
        status: true,
        deadline: true,
        startDate: true,
        updatedAt: true,
        workItem: {
          select: { deadline: true, workspace: true, area: true, space: MARK_SPACE, customer: MARK_CUSTOMER, crmCustomerLinks: MARK_LINKED },
        },
      },
      orderBy: [{ id: "asc" }],
      take: DAY_MARK_CAP + 1,
    }),
  ]);
  const days: Record<Ymd, PlanSpaceKey[]> = {};
  const mark = (row: {
    status: MyWorkEntry["status"];
    deadline: Date | null;
    startDate: Date | null;
    updatedAt: Date;
    workspace: string | null;
    area: string | null;
    space: { key: string } | null;
    customer: { id: string } | null;
  }) => {
    const entry = {
      status: row.status,
      deadline: row.deadline ? dateOnly(row.deadline) : null,
      startDate: row.startDate ? dateOnly(row.startDate) : null,
      closedAt: isClosedStatus(row.status) ? row.updatedAt.toISOString() : null,
    };
    const day = v3DayOf(entry, range, "month", today);
    if (!day) return;
    const key = spaceKeyOf(row);
    const list = (days[day] ??= []);
    if (!list.includes(key)) list.push(key);
  };
  for (const row of capRows(items, DAY_MARK_CAP, "việc của lịch nhỏ").rows) {
    mark({ ...row, customer: row.customer ?? row.crmCustomerLinks[0]?.customer ?? null });
  }
  for (const row of capRows(subtasks, DAY_MARK_CAP, "subtask của lịch nhỏ").rows) {
    const parent = row.workItem;
    mark({
      status: row.status,
      deadline: row.deadline ?? parent.deadline,
      startDate: row.startDate,
      updatedAt: row.updatedAt,
      workspace: parent.workspace,
      area: parent.area,
      space: parent.space,
      customer: parent.customer ?? parent.crmCustomerLinks[0]?.customer ?? null,
    });
  }
  return { month: start, days };
}
