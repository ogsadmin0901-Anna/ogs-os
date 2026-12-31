import type { Priority, WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";
import { WORK_WORKSPACES, displayAreaOf, isWorkArea, type WorkWorkspaceValue } from "@/lib/tasks/task-area-model";

// OGS-187 — Không gian công việc của màn Việc của tôi (V6.3 tab Công việc). Luật THUẦN (client + server + test my-work-space-model.test.ts):
//  - Khoá Không gian của 1 việc (spaceKeyOf): business · ai_os · finance_legal · people · "client:<id khách>". Việc FIN gắn khách
//    (area CLIENTS + workspace finance_legal — OGS-171) nằm ở dòng của KHÁCH, không ở Finance & Legal. Việc Clients chưa gắn khách → "client".
//    Việc chưa có workspace (dữ liệu rất cũ) → Nội bộ · Business (cùng cách OGS-174 coi area trống là Nội bộ).
//  - Ô lọc Không gian: null = mọi Không gian · "client" = mọi khách · "client:<id>" = 1 khách · 4 Không gian nội bộ.
//  - OGS-243 (Anna chốt 24/12): cột "Không gian công việc" + ô lọc chỉ còn đúng 4 dòng Khách hàng · Tài chính · Nhân sự · OS (spaceRowsFor).
//    "Nội bộ – Kinh doanh" (business) KHÔNG phải space: là workspace của việc OS nằm ở space dự án khác OGS OS → gộp vào OS (spaceKeyOf /
//    canonicalSpaceKey), chỉ đổi cách hiển thị, dữ liệu giữ nguyên. Chế độ Ngày vẫn tách nhóm theo từng khách (để biết việc của khách nào).
//  - Màu: 4 Không gian nội bộ màu cố định; khách = CLIENT_PALETTE[hash(mã khách) mod số màu] — tất định, không lưu DB.
//  - Tìm việc: tên + ghi chú, không phân biệt hoa thường / dấu (NFD bỏ dấu, đ/Đ → d).
//  - Nhóm chế độ Ngày theo Không gian, sắp theo hạn rồi ưu tiên; "Chuyển tiếp từ dd/mm" cho việc quá hạn kéo về hôm nay.
//  - Nhãn trên dòng việc theo thứ tự FIN · Agent AI · Riêng tư · Quá hạn · trạng thái (≠ Cần làm) · P0 / P1 / P2.
//  - OGS-355: Không gian thứ 5 General (khoá "general" = workspace general, việc Không gian GENERAL ở space General mã GEN) — dòng sau OS,
//    mọi người đều có (như OS; việc vẫn lọc theo thành viên space), màu riêng.

export const CLIENT_KEY = "client";
const CLIENT_PREFIX = "client:";
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Không gian nội bộ (không phải khách) theo thứ tự cột trái: Business, AI OS, rồi (sau các khách) Finance & Legal, People, General. */
export const INTERNAL_SPACE_KEYS = ["business", "ai_os", "finance_legal", "people", "general"] as const;
export type InternalSpaceKey = (typeof INTERNAL_SPACE_KEYS)[number];

/** Khoá Không gian: 4 Không gian nội bộ · "client" (mọi khách / việc khách chưa gắn khách) · "client:<id>". */
export type PlanSpaceKey = string;

export const clientSpaceKey = (customerId: string): PlanSpaceKey => `${CLIENT_PREFIX}${customerId}`;

/** Khoá Không gian OS (OGS-243): việc OS ở space OGS OS (ai_os) và việc OS cũ ở space dự án khác (business) chung 1 dòng. */
export const OS_SPACE_KEY: InternalSpaceKey = "ai_os";
/** Khoá Không gian General (OGS-355). */
export const GENERAL_WORKSPACE_KEY: InternalSpaceKey = "general";

/** Khoá đã gộp: "business" (trước hiện "Nội bộ – Kinh doanh") → OS; khoá khác giữ nguyên. */
export function canonicalSpaceKey(key: PlanSpaceKey): PlanSpaceKey {
  return key === "business" ? OS_SPACE_KEY : key;
}

/** Id khách của khoá "client:<id>" (khoá khác → null). */
export function customerIdOfKey(key: string | null | undefined): string | null {
  if (!key || !key.startsWith(CLIENT_PREFIX)) return null;
  const id = key.slice(CLIENT_PREFIX.length);
  return CLIENT_ID_RE.test(id) ? id : null;
}

/** Giá trị hợp lệ của ô lọc Không gian (URL ?ws=, GET /api/v1/tasks?workspace=, lựa chọn đã lưu). */
export function isPlanSpaceKey(v: unknown): v is PlanSpaceKey {
  if (typeof v !== "string") return false;
  if ((WORK_WORKSPACES as readonly string[]).includes(v)) return true;
  return customerIdOfKey(v) !== null;
}

/**
 * Ô lọc Không gian đã lưu (trình duyệt / URL) còn hợp với người đang xem không: khoá "client:<id>" chỉ giữ khi khách đó có trong danh
 * sách Không gian người xem thấy (tài khoản khác cùng máy không nhận bộ lọc khách ngoài quyền). Chưa có danh sách → giữ nguyên.
 */
export function knownSpaceFilter(filter: PlanSpaceKey | null, rows: readonly { key: PlanSpaceKey }[] | null | undefined): PlanSpaceKey | null {
  if (filter !== null) filter = canonicalSpaceKey(filter);
  if (filter === null || !rows || customerIdOfKey(filter) === null) return filter;
  return rows.some((r) => r.key === filter) ? filter : null;
}

// ---------- Việc → Không gian ----------

export interface SpaceEntry {
  workspace?: string | null;
  /** WorkArea của việc (subtask: của việc cha). Thiếu = suy theo khách. */
  area?: string | null;
  customer: { id: string } | null;
  /** Space đang chứa việc (subtask: của việc cha) — OGS-243: việc OS cũ ở space People (PEP) hiện là Nhân sự. */
  space?: { key: string } | null;
}

/** Việc FIN gắn khách (Finance tạo ở Clients — OGS-171): workspace finance_legal của việc Clients. */
export function isFinClientEntry(entry: SpaceEntry): boolean {
  if (entry.workspace !== "finance_legal") return false;
  if (entry.area) return entry.area === "CLIENTS";
  return entry.customer !== null;
}

export function spaceKeyOf(entry: SpaceEntry): PlanSpaceKey {
  if (entry.workspace === "client" || isFinClientEntry(entry)) return entry.customer ? clientSpaceKey(entry.customer.id) : CLIENT_KEY;
  const ws = entry.workspace;
  if (ws === "finance_legal" || ws === "people") return ws;
  // OGS-355: việc General (workspace general; dữ liệu thiếu workspace thì xét area).
  if (ws === GENERAL_WORKSPACE_KEY || (!ws && entry.area === "GENERAL")) return GENERAL_WORKSPACE_KEY;
  // OGS-243: việc ghi OS (hoặc chưa có Không gian) mà nằm ở space People → Nhân sự (cùng luật displayAreaOf của màn chi tiết).
  if (displayAreaOf(isWorkArea(entry.area) ? entry.area : null, entry.space?.key) === "PEOPLE") return "people";
  // OGS-243: ai_os, business (việc OS ở space dự án khác) và việc chưa có workspace → OS.
  return OS_SPACE_KEY;
}

/** Khoá Không gian của việc có khớp ô lọc không (null = mọi Không gian; "client" = mọi khách). */
export function spaceKeyMatches(key: PlanSpaceKey, filter: PlanSpaceKey | null): boolean {
  if (filter === null) return true;
  key = canonicalSpaceKey(key);
  filter = canonicalSpaceKey(filter);
  if (filter === CLIENT_KEY) return key === CLIENT_KEY || key.startsWith(CLIENT_PREFIX);
  return key === filter;
}

// ---------- Danh sách Không gian (cột trái / ô lọc / chip) ----------

/** 1 dòng Không gian người xem được thấy (server tính theo bảng quyền — src/lib/my-work.ts). */
export interface MyWorkSpaceRow {
  key: PlanSpaceKey;
  workspace: WorkWorkspaceValue;
  /** Dòng khách: id + tên + mã (mã để tính màu). */
  customer: { id: string; name: string; code: string | null } | null;
}

/** Nhóm vai trò dùng cho danh sách Không gian (cùng nhóm với OGS-174 work-view-model). */
export interface SpaceAudience {
  /** CEO (ceo / v63_ceo) hoặc Admin hệ thống. */
  ceo: boolean;
  finance: boolean;
  people: boolean;
  /** Commercial Manager / Staff. */
  commercial: boolean;
}

/**
 * Nhóm vai trò từ phạm vi xem OGS-174 (session.user.workScope): "all" = CEO / Admin (cả bot); "limited" theo nhóm — Manager / Staff là
 * Commercial. Nhiều vai trò → hợp.
 */
export function spaceAudienceOf(scope: { kind: "all" } | { kind: "limited"; groups: readonly string[] }): SpaceAudience {
  if (scope.kind === "all") return { ceo: true, finance: false, people: false, commercial: false };
  const has = (g: string) => scope.groups.includes(g);
  return { ceo: false, finance: has("finance"), people: has("people"), commercial: has("manager") || has("staff") };
}

/** Trạng thái khách CEO thấy ở cột trái: Đang chào dịch vụ (PITCHING) · Đang đàm phán HĐ (NEGOTIATING — OGS-356) · Đang hoạt động (ACTIVE). */
export const CEO_CLIENT_STATUSES = ["PITCHING", "NEGOTIATING", "ACTIVE"] as const;

/** Vai trò có dòng khách ở cột trái không. */
export const hasClientRows = (a: SpaceAudience): boolean => a.ceo || a.finance || a.commercial;

/**
 * Dòng Không gian theo bảng quyền, OGS-243 (Anna chốt 24/12): đúng 4 Không gian theo thứ tự Khách hàng (CEO / Finance / Commercial — 1 dòng
 * gộp mọi khách) · Tài chính (CEO, Finance) · Nhân sự (CEO, People) · OS (mọi người). Không còn dòng riêng từng khách hay "Nội bộ – Kinh
 * doanh". Nhiều vai trò → hợp. OGS-355: thêm General (mọi người, sau OS).
 */
export function spaceRowsFor(audience: SpaceAudience): MyWorkSpaceRow[] {
  const rows: MyWorkSpaceRow[] = [];
  if (hasClientRows(audience)) rows.push({ key: CLIENT_KEY, workspace: "client", customer: null });
  if (audience.ceo || audience.finance) rows.push({ key: "finance_legal", workspace: "finance_legal", customer: null });
  if (audience.ceo || audience.people) rows.push({ key: "people", workspace: "people", customer: null });
  rows.push({ key: OS_SPACE_KEY, workspace: "ai_os", customer: null });
  rows.push({ key: GENERAL_WORKSPACE_KEY, workspace: "general", customer: null });
  return rows;
}

// ---------- Màu ----------

/** Màu cố định của Không gian nội bộ (+ "client" chung). OGS-355: General xám đậm — khác 4 màu Khách hàng / Tài chính / Nhân sự / OS. */
export const INTERNAL_SPACE_COLOR: Readonly<Record<InternalSpaceKey | typeof CLIENT_KEY, string>> = {
  business: "#2563EB",
  ai_os: "#7C3AED",
  finance_legal: "#D97706",
  people: "#DB2777",
  general: "#334155",
  client: "#0D9488",
};

/**
 * Bảng màu dữ liệu cho khách — tránh màu gần 4 Không gian nội bộ (xanh dương Business, tím AI OS, cam Finance, hồng People) và đỏ
 * Quá hạn: không dùng chàm / tím / đỏ hồng.
 */
export const CLIENT_PALETTE: readonly string[] = [
  "#0D9488", "#0891B2", "#059669", "#65A30D", "#EA580C", "#A16207", "#0E7490", "#4D7C0F", "#57534E", "#7C2D12", "#15803D", "#64748B",
];

/** FNV-1a 32 bit — tất định, như nhau ở mọi máy / mọi lần tải. */
export function hashCode(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Màu của khách theo mã khách (chưa có mã → theo id). */
export function clientColor(customer: { id: string; code?: string | null }): string {
  const seed = customer.code?.trim() || customer.id;
  return CLIENT_PALETTE[hashCode(seed) % CLIENT_PALETTE.length];
}

/** Màu của 1 Không gian. */
export function spaceColor(key: PlanSpaceKey, customer?: { id: string; code?: string | null } | null): string {
  if (key.startsWith(CLIENT_PREFIX)) return clientColor(customer ?? { id: key.slice(CLIENT_PREFIX.length) });
  return INTERNAL_SPACE_COLOR[key as InternalSpaceKey] ?? INTERNAL_SPACE_COLOR.business;
}

// ---------- Tìm việc ----------

/** Chuẩn hoá để tìm: bỏ dấu (NFD), đ/Đ → d, chữ thường, gộp khoảng trắng. */
export function normalizeSearch(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Việc khớp từ khoá (đã chuẩn hoá) trong tên hoặc ghi chú. Từ khoá rỗng = khớp mọi việc. */
export function matchesSearch(entry: { title: string; note?: string | null }, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return normalizeSearch(entry.title).includes(normalizedQuery) || normalizeSearch(entry.note).includes(normalizedQuery);
}

/** Ghi chú để tìm: mô tả HTML → chữ thường (bỏ thẻ), cắt độ dài — server gửi kèm mỗi việc. */
export const NOTE_SEARCH_MAX = 600;

export function noteForSearch(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.slice(0, NOTE_SEARCH_MAX) : null;
}

// ---------- Sắp xếp + nhóm theo Không gian (chế độ Ngày) ----------

const PRIORITY_RANK: Readonly<Record<Priority, number>> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

interface SortEntry {
  deadline: Ymd | null;
  deadlineTime?: string | null;
  priority: Priority;
  title: string;
}

/** Theo hạn (chưa có hạn cuối; cùng ngày: có giờ sớm trước, chỉ ngày = cuối ngày) rồi theo ưu tiên. */
export function compareByDueThenPriority(a: SortEntry, b: SortEntry): number {
  if (a.deadline !== b.deadline) {
    if (!a.deadline) return 1;
    if (!b.deadline) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  const ta = a.deadlineTime ?? "24:00";
  const tb = b.deadlineTime ?? "24:00";
  if (ta !== tb) return ta < tb ? -1 : 1;
  const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (pr !== 0) return pr;
  return a.title.localeCompare(b.title, "vi");
}

export interface SpaceGroup<E> {
  key: PlanSpaceKey;
  workspace: WorkWorkspaceValue;
  customer: { id: string; name: string; code: string | null } | null;
  entries: E[];
  /** Số việc Hoàn thành / tổng trong nhóm. */
  done: number;
  total: number;
}

type GroupEntry = SpaceEntry & SortEntry & { status: WorkItemStatus; customer: { id: string; name: string; code?: string | null } | null };

/**
 * Gom việc của chế độ Ngày theo Không gian, theo thứ tự cột trái (`rows`); khách không có dòng (vd CEO — khách ngoài 2 trạng thái) xếp
 * sau các dòng khách, theo tên. `selected` = ô lọc Không gian: null → bỏ nhóm trống; 1 Không gian cụ thể → nhóm đó luôn có (trống thì màn
 * ghi "Chưa có việc trong kỳ này.").
 */
export function groupBySpace<E extends GroupEntry>(entries: readonly E[], rows: readonly MyWorkSpaceRow[], selected: PlanSpaceKey | null): SpaceGroup<E>[] {
  const byKey = new Map<PlanSpaceKey, E[]>();
  for (const entry of entries) {
    const key = spaceKeyOf(entry);
    const list = byKey.get(key);
    if (list) list.push(entry);
    else byKey.set(key, [entry]);
  }
  const groups: SpaceGroup<E>[] = [];
  const seen = new Set<PlanSpaceKey>();
  const push = (key: PlanSpaceKey, workspace: WorkWorkspaceValue, customer: SpaceGroup<E>["customer"]) => {
    if (seen.has(key)) return;
    seen.add(key);
    const list = [...(byKey.get(key) ?? [])].sort(compareByDueThenPriority);
    const keep = list.length > 0 || (selected !== null && selected !== CLIENT_KEY && key === selected);
    if (!keep) return;
    groups.push({ key, workspace, customer, entries: list, done: list.filter((e) => e.status === "DONE").length, total: list.length });
  };
  // Khách có việc nhưng không có dòng: lấy tên từ việc.
  const extraClients = [...byKey.keys()]
    .filter((key) => key.startsWith(CLIENT_PREFIX) && !rows.some((r) => r.key === key))
    .map((key) => {
      const c = byKey.get(key)?.[0]?.customer;
      return { key, customer: c ? { id: c.id, name: c.name, code: c.code ?? null } : null };
    })
    .sort((a, b) => (a.customer?.name ?? "").localeCompare(b.customer?.name ?? "", "vi"));
  const firstAfterClients = rows.findIndex((r) => r.key === "finance_legal" || r.key === "people");
  const before = firstAfterClients === -1 ? rows : rows.slice(0, firstAfterClients);
  const after = firstAfterClients === -1 ? [] : rows.slice(firstAfterClients);
  for (const r of before) if (spaceKeyMatches(r.key, selected)) push(r.key, r.workspace, r.customer);
  for (const x of extraClients) if (spaceKeyMatches(x.key, selected)) push(x.key, "client", x.customer);
  if (spaceKeyMatches(CLIENT_KEY, selected) && byKey.has(CLIENT_KEY)) push(CLIENT_KEY, "client", null);
  for (const r of after) if (spaceKeyMatches(r.key, selected)) push(r.key, r.workspace, r.customer);
  // Không gian nội bộ không có dòng (vai trò không thấy) nhưng có việc của chính mình → vẫn hiện nhóm.
  for (const key of INTERNAL_SPACE_KEYS) if (byKey.has(key) && spaceKeyMatches(key, selected)) push(key, key, null);
  return groups;
}

/** Tạo việc từ nút + của nhóm: Không gian của form Tạo việc + khách điền sẵn. */
export function createPrefillOf(group: { workspace: WorkWorkspaceValue; customer: { id: string } | null }): {
  area: "CLIENTS" | "FINANCE" | "PEOPLE" | "INTERNAL" | "GENERAL";
  customerId?: string;
} {
  if (group.workspace === "client") return group.customer ? { area: "CLIENTS", customerId: group.customer.id } : { area: "CLIENTS" };
  if (group.workspace === "finance_legal") return { area: "FINANCE" };
  if (group.workspace === "people") return { area: "PEOPLE" };
  if (group.workspace === "general") return { area: "GENERAL" };
  return { area: "INTERNAL" };
}

// ---------- Chuyển tiếp ----------

/** "2026-12-05" → "05/12". */
export function ddmm(ymd: Ymd): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}

/**
 * Việc quá hạn chưa xong được kéo về Ngày của hôm nay → hạn gốc (hiện "Chuyển tiếp từ dd/mm"); việc khác → null. Hạn không đổi.
 */
export function carriedFrom(entry: { status: WorkItemStatus; deadline: Ymd | null }, shownDay: Ymd, today: Ymd): Ymd | null {
  if (shownDay !== today || isClosedStatus(entry.status) || !entry.deadline) return null;
  return entry.deadline < today ? entry.deadline : null;
}

// ---------- Nhãn trên dòng việc ----------

export type EntryTag =
  | { kind: "fin" }
  | { kind: "agent" }
  | { kind: "private" }
  | { kind: "created" }
  | { kind: "overdue" }
  | { kind: "status"; status: WorkItemStatus }
  | { kind: "priority"; level: "P0" | "P1" | "P2" };

const PRIORITY_LEVEL: Partial<Record<Priority, "P0" | "P1" | "P2">> = { CRITICAL: "P0", HIGH: "P1", MEDIUM: "P2" };

/** Nhãn theo đúng thứ tự spec: FIN · Agent AI · 🔒 Riêng tư · Mình tạo (OGS-235) · Quá hạn · trạng thái (≠ Cần làm) · ưu tiên P0 / P1 / P2 (Thấp: không nhãn). */
export function entryTags(
  entry: SpaceEntry & { status: WorkItemStatus; priority: Priority; isPrivate?: boolean; createdByMe?: boolean },
  flags: { isAgent: boolean; overdue: boolean },
): EntryTag[] {
  const tags: EntryTag[] = [];
  if (isFinClientEntry(entry)) tags.push({ kind: "fin" });
  if (flags.isAgent) tags.push({ kind: "agent" });
  if (entry.isPrivate) tags.push({ kind: "private" });
  // OGS-235: việc mình tạo đang giao người khác.
  if (entry.createdByMe) tags.push({ kind: "created" });
  if (flags.overdue) tags.push({ kind: "overdue" });
  if (entry.status !== "TODO") tags.push({ kind: "status", status: entry.status });
  const level = PRIORITY_LEVEL[entry.priority];
  if (level) tags.push({ kind: "priority", level });
  return tags;
}
