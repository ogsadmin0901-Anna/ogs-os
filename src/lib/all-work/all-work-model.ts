import type { Prisma, WorkItemStatus } from "@prisma/client";
import { addDays, calendarWeekStart, isYmd, type Ymd } from "@/lib/calendar-time";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { workKindWhere, type AssigneeKind } from "@/lib/work-kind/work-kind-model";

// Màn "Tất cả việc" (OGS-141) — THUẦN (dùng được ở client + server), test: all-work-model.test.ts.
//  - Bộ lọc nằm trên URL (thẻ "Việc chưa gán người" ở Tổng quan CEO mở thẳng được): Người làm (có "Chưa gán"), Khách hàng, Dự án,
//    Không gian, Trạng thái, Hạn (Hôm nay / Quá hạn / Tuần này), Người | Agent AI (mặc định Người), Nhóm theo.
//  - Không chọn trạng thái → chỉ việc còn mở (không tính Xong / Hủy). Chọn trạng thái → đúng các trạng thái đó.
//  - Việc = work item thuộc 1 space còn dùng, đã quyết định làm (không phải đề xuất Discovery / đề xuất PO chưa duyệt), không phải
//    Epic / Deal. Không lọc theo thành viên space hay Mức bảo mật — người gọi đã kiểm quyền "Xem tất cả việc" (all-work-access.ts).
//  - OGS-145: bộ lọc "Freelancer" (chọn 1 freelancer trong danh bạ) — việc có freelancer đó ở ô Người phối hợp (freelancerIds).
//  - Lối tắt "Chưa gán người" / "Quá hạn" / "Hạn hôm nay": đặt đúng 1 bộ lọc, giữ các bộ lọc khác; số đếm = số dòng khi bấm.

export const ALL_WORK_PATH = "/all-work";
/** Số dòng mỗi lần tải (nút "Xem thêm"). */
export const ALL_WORK_PAGE_SIZE = 100;
/** Giá trị "Chưa có" (Chưa gán / Không có khách / Không có dự án) trong bộ lọc + URL. */
export const NONE = "none";
/** Trần số giá trị của 1 bộ lọc (URL tự gõ quá dài). */
const MAX_VALUES = 50;
/** Trần vị trí bắt đầu của "Xem thêm". */
export const ALL_WORK_MAX_OFFSET = 100_000;

export const ALL_WORK_STATUSES: readonly WorkItemStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE", "CANCELLED"];
/** Trạng thái đóng — mặc định không tính. */
export const CLOSED_WORK_STATUSES: readonly WorkItemStatus[] = ["DONE", "CANCELLED"];

export type AllWorkDue = "today" | "overdue" | "week";
export const ALL_WORK_DUES: readonly AllWorkDue[] = ["today", "overdue", "week"];
export type AllWorkGroup = "none" | "assignee" | "customer";
export const ALL_WORK_GROUPS: readonly AllWorkGroup[] = ["none", "assignee", "customer"];
export type AllWorkShortcut = "unassigned" | "overdue" | "today";
export const ALL_WORK_SHORTCUTS: readonly AllWorkShortcut[] = ["unassigned", "overdue", "today"];
const KINDS: readonly AssigneeKind[] = ["people", "agent", "all"];

export interface AllWorkQuery {
  /** Id người làm; NONE = Chưa gán. [] = mọi người. */
  assignee: string[];
  /** Id khách; NONE = Không có khách. */
  customer: string[];
  /** Id dự án; NONE = Không có dự án. */
  project: string[];
  space: string[];
  /** Id freelancer (OGS-145) — chỉ chọn 1; null = không lọc. */
  freelancer: string | null;
  /** [] = mọi trạng thái còn mở. */
  status: WorkItemStatus[];
  due: AllWorkDue | null;
  kind: AssigneeKind;
  group: AllWorkGroup;
}

export const DEFAULT_ALL_WORK_QUERY: AllWorkQuery = {
  assignee: [],
  customer: [],
  project: [],
  space: [],
  freelancer: null,
  status: [],
  due: null,
  kind: "people",
  group: "none",
};

// ---------- URL ----------

export type RawSearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

function parseList(raw: string | string[] | undefined, allowNone: boolean): string[] {
  const out: string[] = [];
  for (const part of first(raw).split(",")) {
    const v = part.trim();
    if (!v || out.includes(v)) continue;
    if (v === NONE ? !allowNone : !ID_RE.test(v)) continue;
    out.push(v);
    if (out.length >= MAX_VALUES) break;
  }
  return out;
}

function pick<T extends string>(raw: string | string[] | undefined, options: readonly T[], fallback: T): T;
function pick<T extends string>(raw: string | string[] | undefined, options: readonly T[], fallback: null): T | null;
function pick<T extends string>(raw: string | string[] | undefined, options: readonly T[], fallback: T | null): T | null {
  const v = first(raw);
  return (options as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Đọc bộ lọc từ URL — giá trị lạ bị bỏ qua (không báo lỗi). */
export function parseAllWorkQuery(params: RawSearchParams): AllWorkQuery {
  const status = first(params.status)
    .split(",")
    .map((s) => s.trim())
    .filter((s, i, all): s is WorkItemStatus => (ALL_WORK_STATUSES as readonly string[]).includes(s) && all.indexOf(s) === i);
  return {
    assignee: parseList(params.assignee, true),
    customer: parseList(params.customer, true),
    project: parseList(params.project, true),
    space: parseList(params.space, false),
    freelancer: parseList(params.freelancer, false)[0] ?? null,
    status: ALL_WORK_STATUSES.filter((s) => status.includes(s)),
    due: pick(params.due, ALL_WORK_DUES, null),
    kind: pick(params.kind, KINDS, "people"),
    group: pick(params.group, ALL_WORK_GROUPS, "none"),
  };
}

/** Chuỗi query (không có "?") — chỉ ghi giá trị khác mặc định, thứ tự cố định. */
export function allWorkQueryString(q: AllWorkQuery): string {
  const sp = new URLSearchParams();
  if (q.assignee.length) sp.set("assignee", q.assignee.join(","));
  if (q.customer.length) sp.set("customer", q.customer.join(","));
  if (q.project.length) sp.set("project", q.project.join(","));
  if (q.space.length) sp.set("space", q.space.join(","));
  if (q.freelancer) sp.set("freelancer", q.freelancer);
  if (q.status.length) sp.set("status", q.status.join(","));
  if (q.due) sp.set("due", q.due);
  if (q.kind !== "people") sp.set("kind", q.kind);
  if (q.group !== "none") sp.set("group", q.group);
  return sp.toString();
}

export function allWorkHref(q: Partial<AllWorkQuery> = {}): string {
  const qs = allWorkQueryString({ ...DEFAULT_ALL_WORK_QUERY, ...q });
  return qs ? `${ALL_WORK_PATH}?${qs}` : ALL_WORK_PATH;
}

/** Link thẻ "Việc chưa gán người" ở Tổng quan CEO. */
export const UNASSIGNED_WORK_HREF = allWorkHref({ assignee: [NONE] });

/** Trang chi tiết chỉ xem. */
export function allWorkItemHref(workItemId: string): string {
  return `${ALL_WORK_PATH}/${encodeURIComponent(workItemId)}`;
}

/** Số ô lọc đang dùng (không tính Người | Agent AI và Nhóm theo). */
export function allWorkFilterCount(q: AllWorkQuery): number {
  return [q.assignee.length, q.customer.length, q.project.length, q.space.length, q.freelancer ? 1 : 0, q.status.length, q.due ? 1 : 0].filter((n) => n > 0).length;
}

/** Bỏ mọi ô lọc, giữ Người | Agent AI và Nhóm theo. */
export function clearAllWorkFilters(q: AllWorkQuery): AllWorkQuery {
  return { ...DEFAULT_ALL_WORK_QUERY, kind: q.kind, group: q.group };
}

// ---------- Lối tắt ----------

export function shortcutActive(q: AllWorkQuery, s: AllWorkShortcut): boolean {
  if (s === "unassigned") return q.assignee.length === 1 && q.assignee[0] === NONE;
  return q.due === s;
}

/** Bộ lọc khi lối tắt được bật (giữ các ô khác). */
export function withShortcut(q: AllWorkQuery, s: AllWorkShortcut): AllWorkQuery {
  return s === "unassigned" ? { ...q, assignee: [NONE] } : { ...q, due: s };
}

/** Bấm lối tắt: chưa bật → đặt bộ lọc; đang bật → bỏ đúng bộ lọc đó. */
export function toggleShortcut(q: AllWorkQuery, s: AllWorkShortcut): AllWorkQuery {
  if (!shortcutActive(q, s)) return withShortcut(q, s);
  return s === "unassigned" ? { ...q, assignee: [] } : { ...q, due: null };
}

// ---------- Hạn ----------

/** Chủ nhật cuối tuần (T2 → CN) chứa `today` — cùng tuần với weekEndOf / deadlineBucket của Việc của tôi (my-work-groups.ts). */
const weekEndOf = (today: Ymd): Ymd => addDays(calendarWeekStart(today), 6);

/**
 * Khoảng hạn (ngày VN, gồm 2 đầu) của 1 lựa chọn Hạn — khớp nhóm hạn của Việc của tôi (deadlineBucket): Quá hạn = "overdue",
 * Hôm nay = "today", Tuần này = "today" + "week" (hôm nay → Chủ nhật).
 */
export function dueRange(due: AllWorkDue, today: Ymd): { from: Ymd | null; to: Ymd } {
  if (due === "overdue") return { from: null, to: addDays(today, -1) };
  if (due === "today") return { from: today, to: today };
  return { from: today, to: weekEndOf(today) };
}

/** Hạn `deadline` có khớp lựa chọn Hạn không (bản trong bộ nhớ của điều kiện truy vấn — test). */
export function matchesDue(deadline: Ymd | null, due: AllWorkDue, today: Ymd): boolean {
  if (!deadline || !isYmd(deadline)) return false;
  const { from, to } = dueRange(due, today);
  return (from === null || deadline >= from) && deadline <= to;
}

// ---------- Điều kiện truy vấn (Prisma) ----------

/** @db.Date ↔ "YYYY-MM-DD". */
export const dbDate = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);

const EPIC = "Epic";
const DEAL = "Deal";

/** "Việc" của màn: thuộc 1 space còn dùng, đã quyết định làm, việc thật, không phải Epic / Deal. Không lọc quyền xem. */
export function allWorkBaseWhere(): Prisma.WorkItemWhereInput {
  return {
    AND: [
      { spaceId: { not: null } },
      { space: { is: { type: { not: "DISCOVERY" } } } },
      IN_DELIVERY,
      visibleWorkWhere(),
      { OR: [{ typeId: null }, { workItemType: { is: { name: { notIn: [EPIC, DEAL] } } } }] },
    ],
  };
}

function idsOrNone(field: "assigneeId" | "customerId", values: readonly string[]): Prisma.WorkItemWhereInput | null {
  if (values.length === 0) return null;
  const ids = values.filter((v) => v !== NONE);
  const or: Prisma.WorkItemWhereInput[] = [];
  if (ids.length) or.push({ [field]: { in: ids } });
  if (values.includes(NONE)) or.push({ [field]: null });
  return { OR: or };
}

/** Dự án của việc = dự án của chính nó (việc là Epic của dự án) hoặc của Epic cha — cùng luật với Việc của tôi. */
function projectWhere(values: readonly string[]): Prisma.WorkItemWhereInput | null {
  if (values.length === 0) return null;
  const ids = values.filter((v) => v !== NONE);
  const or: Prisma.WorkItemWhereInput[] = [];
  if (ids.length) {
    or.push({ projectGroup: { is: { projectId: { in: ids } } } });
    or.push({ parent: { is: { projectGroup: { is: { projectId: { in: ids } } } } } });
  }
  if (values.includes(NONE)) {
    or.push({ AND: [{ projectGroup: { is: null } }, { OR: [{ parentId: null }, { parent: { is: { projectGroup: { is: null } } } }] }] });
  }
  return { OR: or };
}

function dueWhere(due: AllWorkDue, today: Ymd): Prisma.WorkItemWhereInput {
  const { from, to } = dueRange(due, today);
  return { deadline: from === null ? { lte: dbDate(to) } : { gte: dbDate(from), lte: dbDate(to) } };
}

/** Điều kiện đầy đủ của bộ lọc. `agentIds` = tài khoản agent (phân loại Người | Agent AI — OGS-118). */
export function allWorkWhere(q: AllWorkQuery, ctx: { today: Ymd; agentIds: readonly string[] }): Prisma.WorkItemWhereInput {
  const and: Prisma.WorkItemWhereInput[] = [allWorkBaseWhere()];
  and.push(q.status.length ? { status: { in: [...q.status] } } : { status: { notIn: [...CLOSED_WORK_STATUSES] } });
  for (const part of [idsOrNone("assigneeId", q.assignee), idsOrNone("customerId", q.customer), projectWhere(q.project)]) {
    if (part) and.push(part);
  }
  if (q.space.length) and.push({ spaceId: { in: [...q.space] } });
  if (q.freelancer) and.push({ freelancerIds: { has: q.freelancer } });
  if (q.due) and.push(dueWhere(q.due, ctx.today));
  if (q.kind !== "all") and.push(workKindWhere(q.kind, ctx.agentIds));
  return { AND: and };
}

/** Thứ tự dòng: theo nhóm (người làm / khách — "Chưa có" cuối) rồi hạn sớm trước (chưa có hạn cuối), mới sửa trước. */
export function allWorkOrderBy(group: AllWorkGroup): Prisma.WorkItemOrderByWithRelationInput[] {
  const byDeadline: Prisma.WorkItemOrderByWithRelationInput[] = [
    { deadline: { sort: "asc", nulls: "last" } },
    { updatedAt: "desc" },
    { id: "asc" },
  ];
  if (group === "assignee") return [{ assignee: { name: "asc" } }, { assigneeId: { sort: "asc", nulls: "last" } }, ...byDeadline];
  if (group === "customer") return [{ customer: { name: "asc" } }, { customerId: { sort: "asc", nulls: "last" } }, ...byDeadline];
  return byDeadline;
}

// ---------- Dữ liệu gửi xuống giao diện ----------

export interface AllWorkNamed {
  id: string;
  name: string;
}

export interface AllWorkRow {
  id: string;
  /** "OGS-138"; null = việc cũ chưa có số. */
  key: string | null;
  title: string;
  type: { name: string; icon: string; color: string } | null;
  space: AllWorkNamed;
  customer: AllWorkNamed | null;
  project: AllWorkNamed | null;
  assignee: AllWorkNamed | null;
  status: WorkItemStatus;
  priority: string;
  deadline: Ymd | null;
}

export interface AllWorkGroupCount {
  /** Id người làm / khách; null = Chưa gán / Không có khách. */
  id: string | null;
  count: number;
}

export interface AllWorkCounts {
  total: number;
  shortcuts: Record<AllWorkShortcut, number>;
  kinds: { people: number; agent: number; all: number };
  /** Số việc của từng nhóm (chỉ khi đang nhóm theo). */
  groups: AllWorkGroupCount[];
}

export interface AllWorkPage {
  today: Ymd;
  offset: number;
  rows: AllWorkRow[];
  hasMore: boolean;
  /** Chỉ có ở lần tải đầu (offset 0). */
  counts: AllWorkCounts | null;
}

/** Mã việc: mã riêng (taskCode) hoặc "<mã space>-<số>". */
export function workKey(item: { taskNumber: number | null; taskCode?: string | null; space: { key: string } | null }): string | null {
  if (item.taskCode) return item.taskCode;
  return item.space && item.taskNumber ? `${item.space.key}-${item.taskNumber}` : null;
}

/** Khoá nhóm của 1 dòng (null = Chưa gán / Không có khách); group "none" → luôn "". */
export function groupKeyOf(row: Pick<AllWorkRow, "assignee" | "customer">, group: AllWorkGroup): string | null {
  if (group === "assignee") return row.assignee?.id ?? null;
  if (group === "customer") return row.customer?.id ?? null;
  return "";
}

export interface AllWorkSection {
  key: string | null;
  /** Tên nhóm; null = "Chưa gán" / "Không có khách hàng" (giao diện tự dịch). */
  name: string | null;
  /** Tổng số việc của nhóm (máy chủ đếm) — chưa có thì bằng số dòng đã tải. */
  total: number;
  rows: AllWorkRow[];
}

/** Chia các dòng đã tải (đã xếp theo nhóm ở máy chủ) thành các nhóm liên tiếp. Không nhóm → 1 nhóm. */
export function sectionsOf(rows: readonly AllWorkRow[], group: AllWorkGroup, counts: readonly AllWorkGroupCount[]): AllWorkSection[] {
  if (group === "none") return [{ key: "", name: "", total: rows.length, rows: [...rows] }];
  const totals = new Map(counts.map((c) => [c.id, c.count]));
  const sections: AllWorkSection[] = [];
  for (const row of rows) {
    const key = groupKeyOf(row, group);
    let section = sections.find((s) => s.key === key);
    if (!section) {
      const name = group === "assignee" ? (row.assignee?.name ?? null) : (row.customer?.name ?? null);
      section = { key, name, total: 0, rows: [] };
      sections.push(section);
    }
    section.rows.push(row);
  }
  for (const s of sections) s.total = Math.max(totals.get(s.key) ?? 0, s.rows.length);
  return sections;
}

export interface AllWorkOption {
  id: string;
  name: string;
  /** Dòng phụ (không gian của dự án). */
  hint?: string;
  isAgent?: boolean;
  /** Freelancer đã ẩn khỏi danh bạ (vẫn lọc được việc cũ). */
  archived?: boolean;
}

/** Lựa chọn của các ô lọc (máy chủ nạp 1 lần khi mở trang). */
export interface AllWorkOptions {
  assignees: AllWorkOption[];
  customers: AllWorkOption[];
  projects: AllWorkOption[];
  spaces: AllWorkOption[];
  /** Danh bạ freelancer (OGS-145) — cả đã ẩn. */
  freelancers: AllWorkOption[];
}

/** Vị trí bắt đầu hợp lệ của "Xem thêm" (số nguyên 0…ALL_WORK_MAX_OFFSET). */
export function parseOffset(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= ALL_WORK_MAX_OFFSET ? value : null;
}
