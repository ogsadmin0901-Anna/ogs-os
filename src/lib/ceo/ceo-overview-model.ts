// Tổng quan CEO – tab Điều hành (OGS-36, spec 03.1) — luật THUẦN (không db), dùng chung trang, server action, CSV và test.
// Thẻ, danh sách chung và Xuất CSV đi qua CÙNG 1 hàm chọn ID (selectCardIds) → số trên thẻ luôn = số dòng danh sách = số dòng CSV.
// Truy vấn DB (src/lib/ceo/ceo-queries.ts) chỉ thu hẹp ứng viên theo cùng điều kiện; quyết định cuối cùng nằm ở đây.
// Test: ceo-overview-model.test.ts.

import { addDays, isYmd, type Ymd } from "@/lib/calendar-time";
import { deadlineBucket } from "@/components/my-tasks/my-work-groups";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import { catalogKey } from "@/lib/crm/customer-catalog-model";
import { NONE_FILTER } from "@/lib/crm/customer-list-filter";
import { customerListCodec } from "@/lib/crm/customer-list-query";

/** Quyền mới "Xem Tổng quan CEO" (catalog RBAC). Admin hệ thống luôn có (bypass của can()). */
export const CEO_PERMISSION = "ceo.view" as const;
/** OGS-188: trang /ceo (mọi tab) mở cho người có ÍT NHẤT 1 quyền: "Xem CEO Overview" (V6.3) hoặc "Xem Tổng quan CEO". Admin qua bypass. */
export const CEO_PAGE_PERMISSIONS = ["ceo.overview", "ceo.view"] as const;
export const CEO_PATH = "/ceo";
export const CEO_LIST_PATH = "/ceo/list";
export const CEO_DENIED = "Bạn không có quyền xem Tổng quan CEO";

/** Danh sách mở được từ thẻ. Thẻ "Task" có 2 vế: quá hạn + chờ duyệt. */
export const CEO_LIST_KINDS = ["deals", "projects", "overdue", "review"] as const;
export type CeoListKind = (typeof CEO_LIST_KINDS)[number];
export const isCeoListKind = (value: unknown): value is CeoListKind =>
  typeof value === "string" && (CEO_LIST_KINDS as readonly string[]).includes(value);

export const CEO_KIND_LABEL: Record<CeoListKind, string> = {
  deals: "Deal cần chốt",
  projects: "Dự án đang chạy",
  overdue: "Task quá hạn",
  review: "Task chờ duyệt",
};

/** Dòng "Nguồn: …" trên thẻ. */
export const CEO_KIND_SOURCE: Record<CeoListKind, string> = {
  deals: "Deal – mọi space CRM bạn được xem",
  projects: "Dự án – mọi space bạn được xem",
  overdue: "Task – mọi space bạn được xem",
  review: "Task – mọi space bạn được xem",
};

export const CEO_NOT_AVAILABLE = "Chưa có";
export const CEO_REVENUE_REASON = "chưa có nguồn số thu / đối soát";
export const CEO_NO_SPACE_REASON = "bạn chưa được xem space nào";
export const CEO_NO_REVIEW_REASON = "hệ thống chưa có trạng thái Chờ duyệt";
export const CEO_PERIOD_ERROR = "Từ ngày phải trước hoặc bằng Đến ngày";
export const CEO_DATE_ERROR = "Ngày không hợp lệ";

/** Số dòng 1 trang danh sách. */
export const CEO_PAGE_SIZE = 50;
/** Trần ứng viên đọc từ DB cho 1 thẻ (vượt → log, chỉ dùng chừng này dòng). */
export const CEO_CANDIDATE_CAP = 20000;

/** Tên loại việc của deal CRM (WorkItemType.name). */
export const DEAL_TYPE_NAME = "Deal";

/** Trạng thái dự án KHÔNG tính "đang chạy": Xong / Tạm dừng / Hủy (mã check-in = mã Goal). */
export const PROJECT_STOPPED_STATUSES = ["DONE", "PAUSED", "CANCELLED"] as const;

/** Trạng thái việc "đã đóng": Xong / Hủy (OGS-35). Chỉ giữ mã có thật trong enum đang chạy. */
const CLOSED_TASK_STATUSES = ["DONE", "CANCELLED"] as const;
/** Mã "Chờ duyệt" (OGS-35) — kiểu string vì enum Prisma trên nhánh chưa gộp OGS-35 chưa có mã này. */
export const REVIEW_STATUS: string = "IN_REVIEW";

export function closedTaskStatuses(available: readonly string[]): string[] {
  return CLOSED_TASK_STATUSES.filter((s) => available.includes(s));
}
export const isClosedTaskStatus = (status: string): boolean => (CLOSED_TASK_STATUSES as readonly string[]).includes(status);
/** Enum trạng thái việc đã có "Chờ duyệt" chưa (OGS-35 Phần A đã gộp chưa). */
export const hasReviewStatus = (available: readonly string[]): boolean => available.includes(REVIEW_STATUS);

// ---------- Tham số URL (kỳ, bộ lọc, thẻ, trang) ----------

export interface CeoPeriod {
  from: Ymd;
  to: Ymd;
}

export interface CeoQuery extends CeoPeriod {
  /** Phòng ban HR (gồm phòng con); "" = mọi team. */
  team: string;
  /** CrmCustomer.id; "" = mọi khách. */
  customer: string;
  card: CeoListKind | null;
  page: number;
  /** Lỗi bộ lọc (kỳ sai) → không truy vấn. */
  error: string | null;
}

export type RawParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const cleanId = (v: string): string => (ID_RE.test(v) ? v : "");

/** Tham số URL của Tổng quan CEO / danh sách chung (breadcrumb OGS-63 chỉ nhớ đúng các tham số này). */
export const CEO_URL_KEYS = ["from", "to", "team", "customer", "card", "page"] as const;

/** Nhãn ngắn của danh sách chung trên breadcrumb bản ghi gốc (vd "Task quá hạn"). */
export const ceoListFilterLabel = (params: URLSearchParams): string | null => {
  const card = params.get("card");
  return isCeoListKind(card) ? CEO_KIND_LABEL[card] : null;
};

/** Chuẩn hoá tham số từ client (server action là endpoint public): chỉ giữ giá trị chuỗi, tối đa 200 ký tự. */
export function toRawParams(input: unknown): RawParams {
  const out: RawParams = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const key of CEO_URL_KEYS) {
    const v = (input as Record<string, unknown>)[key];
    if (typeof v === "string") out[key] = v.slice(0, 200);
  }
  return out;
}

/** Tháng chứa `today` (giờ VN): ngày 1 → ngày cuối tháng. */
export function monthPeriod(today: Ymd): CeoPeriod {
  const from = `${today.slice(0, 7)}-01`;
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from, to: addDays(next, -1) };
}

/** Đọc tham số URL. Thiếu kỳ → tháng hiện tại; kỳ sai → `error` (trang không truy vấn). */
export function parseCeoQuery(params: RawParams, today: Ymd): CeoQuery {
  const def = monthPeriod(today);
  const rawFrom = first(params.from);
  const rawTo = first(params.to);
  const from = rawFrom || def.from;
  const to = rawTo || def.to;
  let error: string | null = null;
  if (!isYmd(from) || !isYmd(to)) error = CEO_DATE_ERROR;
  else if (from > to) error = CEO_PERIOD_ERROR;
  const card = first(params.card);
  const page = Number.parseInt(first(params.page), 10);
  return {
    from,
    to,
    team: cleanId(first(params.team)),
    customer: cleanId(first(params.customer)),
    card: isCeoListKind(card) ? card : null,
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 100000) : 1,
    error,
  };
}

/** Chuỗi query giữ kỳ + bộ lọc (+ thẻ, trang nếu có). Trang 1 không ghi. */
export function ceoQueryString(q: Pick<CeoQuery, "from" | "to" | "team" | "customer"> & { card?: CeoListKind | null; page?: number }): string {
  const sp = new URLSearchParams();
  sp.set("from", q.from);
  sp.set("to", q.to);
  if (q.team) sp.set("team", q.team);
  if (q.customer) sp.set("customer", q.customer);
  if (q.card) sp.set("card", q.card);
  if (q.page && q.page > 1) sp.set("page", String(q.page));
  return sp.toString();
}

/** Tab Điều hành giữ kỳ + bộ lọc. OGS-188: tab mặc định của /ceo là Mục tiêu kinh doanh → link luôn mang ?tab=ops. */
export const ceoOverviewHref = (q: Pick<CeoQuery, "from" | "to" | "team" | "customer">) =>
  `${CEO_PATH}?tab=ops&${ceoQueryString({ from: q.from, to: q.to, team: q.team, customer: q.customer })}`;
export const ceoListHref = (q: Pick<CeoQuery, "from" | "to" | "team" | "customer">, card: CeoListKind, page = 1) =>
  `${CEO_LIST_PATH}?${ceoQueryString({ from: q.from, to: q.to, team: q.team, customer: q.customer, card, page })}`;

/** "01/12/2026 – 31/12/2026". */
export const fmtYmd = (d: Ymd): string => d.split("-").reverse().join("/");
export const periodLabel = (p: CeoPeriod): string => `${fmtYmd(p.from)} – ${fmtYmd(p.to)}`;

// ---------- Định nghĩa thẻ (spec mục 6) ----------

export interface CeoFilters extends CeoPeriod {
  /** Người thuộc team đã chọn (gồm phòng con); null = không lọc team. */
  teamUserIds: ReadonlySet<string> | null;
  /** null = không lọc khách. */
  customerId: string | null;
}

export interface DealFacts {
  id: string;
  status: string;
  deadline: Ymd | null;
  stageName: string | null;
  stagePhase: string | null;
  /** Deal Owner (PIC deal); trống thì lấy người được giao. */
  ownerId: string | null;
  assigneeId: string | null;
  customerId: string | null;
}

export interface ProjectFacts {
  id: string;
  status: string;
  startDate: Ymd | null;
  endDate: Ymd | null;
  ownerId: string | null;
  /** Khách gắn với dự án qua bảng nối Khách ↔ Dự án (OGS-61). */
  customerIds: readonly string[];
}

export interface TaskFacts {
  id: string;
  status: string;
  deadline: Ymd | null;
  assigneeId: string | null;
  customerId: string | null;
}

/** PIC của deal: Deal Owner, trống → người được giao. */
export const dealPicId = (d: Pick<DealFacts, "ownerId" | "assigneeId">): string | null => d.ownerId ?? d.assigneeId;

const inTeam = (picId: string | null, f: CeoFilters) => f.teamUserIds === null || (picId !== null && f.teamUserIds.has(picId));
const ofCustomer = (customerId: string | null, f: CeoFilters) => f.customerId === null || customerId === f.customerId;

/** Deal cần chốt: Deal Status = Open, có Hạn ≤ ngày cuối kỳ (gồm cả quá hạn). Không có Hạn → không đếm. */
export function isDealToClose(d: DealFacts, f: CeoFilters): boolean {
  if (dealOutcome(d.status, d.stageName, d.stagePhase) !== "OPEN") return false;
  if (!d.deadline || d.deadline > f.to) return false;
  return inTeam(dealPicId(d), f) && ofCustomer(d.customerId, f);
}

/**
 * OGS-135: deal đang mở CHƯA có Hạn (ngày dự kiến chốt) — không tính vào số chính của thẻ "Deal cần chốt", đếm riêng thành dòng
 * "chưa có ngày chốt: n" (chỉ hiện số). Áp cùng bộ lọc Team / Khách như thẻ.
 */
export function isOpenDealWithoutDue(d: DealFacts, f: CeoFilters): boolean {
  if (dealOutcome(d.status, d.stageName, d.stagePhase) !== "OPEN") return false;
  if (d.deadline) return false;
  return inTeam(dealPicId(d), f) && ofCustomer(d.customerId, f);
}

/** Dự án đang chạy: trạng thái khác Xong / Tạm dừng / Hủy và [startDate, endDate] giao với kỳ (thiếu ngày = không giới hạn đầu đó). */
export function isProjectRunning(p: ProjectFacts, f: CeoFilters): boolean {
  if ((PROJECT_STOPPED_STATUSES as readonly string[]).includes(p.status)) return false;
  if (p.startDate && p.startDate > f.to) return false;
  if (p.endDate && p.endDate < f.from) return false;
  return inTeam(p.ownerId, f) && (f.customerId === null || p.customerIds.includes(f.customerId));
}

/** Task quá hạn: chưa đóng, Hạn trong kỳ và Hạn < hôm nay (deadlineBucket = "overdue"). */
export function isOverdueTask(t: TaskFacts, f: CeoFilters, today: Ymd): boolean {
  if (isClosedTaskStatus(t.status) || !t.deadline) return false;
  if (t.deadline < f.from || t.deadline > f.to) return false;
  if (deadlineBucket(t.deadline, today) !== "overdue") return false;
  return inTeam(t.assigneeId, f) && ofCustomer(t.customerId, f);
}

/** Task chờ duyệt: trạng thái Chờ duyệt TẠI LÚC XEM (không theo kỳ). */
export function isReviewTask(t: TaskFacts, f: CeoFilters): boolean {
  return t.status === REVIEW_STATUS && inTeam(t.assigneeId, f) && ofCustomer(t.customerId, f);
}

/** Lọc + bỏ trùng ID (giữ thứ tự đầu tiên). Dùng cho thẻ, danh sách, CSV. */
export function selectIds<T extends { id: string }>(rows: readonly T[], keep: (row: T) => boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    if (seen.has(row.id) || !keep(row)) continue;
    seen.add(row.id);
    out.push(row.id);
  }
  return out;
}

export type CardCandidates =
  | { kind: "deals"; rows: readonly DealFacts[] }
  | { kind: "projects"; rows: readonly ProjectFacts[] }
  | { kind: "overdue"; rows: readonly TaskFacts[] }
  | { kind: "review"; rows: readonly TaskFacts[] };

/** HÀM CHUNG: ID duy nhất khớp định nghĩa thẻ (thẻ đếm = danh sách = CSV). */
export function selectCardIds(c: CardCandidates, f: CeoFilters, today: Ymd): string[] {
  switch (c.kind) {
    case "deals":
      return selectIds(c.rows, (r) => isDealToClose(r, f));
    case "projects":
      return selectIds(c.rows, (r) => isProjectRunning(r, f));
    case "overdue":
      return selectIds(c.rows, (r) => isOverdueTask(r, f, today));
    case "review":
      return selectIds(c.rows, (r) => isReviewTask(r, f));
  }
}

// ---------- Khối Khách hàng (OGS-135) ----------

/** 1 khách (CrmCustomer) ở space CRM người xem được xem. */
export interface CustomerFacts {
  id: string;
  spaceId: string;
  /** Ngày tạo theo giờ VN. */
  createdYmd: Ymd;
  /** Trạng thái hồ sơ (CrmProfileStatus.id); null = chưa có. */
  statusId: string | null;
  /** PIC khách (CrmCustomer.ownerId). */
  ownerId: string | null;
  ownerName: string | null;
  /** Tên nguồn lead; null = chưa có. */
  sourceName: string | null;
}

/** 1 dòng danh mục Trạng thái hồ sơ của 1 space CRM. */
export interface ProfileStatusItem {
  id: string;
  spaceId: string;
  name: string;
  order: number;
  active: boolean;
  color: string | null;
}

/** Space CRM người xem được xem — `createdAt` (ISO / số ms) chỉ để xếp: space tạo sớm nhất đứng đầu. */
export interface CrmSpaceFacts {
  id: string;
  createdAt: number;
}

/** Đích của link "mở danh sách khách đã lọc": space + id trạng thái trong space đó (NONE_STATUS = chưa có trạng thái). */
export interface CustomerStatusTarget {
  spaceId: string;
  statusId: string;
}

export const NONE_STATUS = "none" as const;

export interface CustomerStatusRow {
  /** Khoá gộp (tên trạng thái chuẩn hoá) — "none" cho dòng "Chưa có trạng thái". */
  key: string;
  /** Tên trong danh mục (của space đầu tiên có trạng thái này); dòng "Chưa có trạng thái" → null. */
  name: string | null;
  color: string | null;
  count: number;
  /** % trên tổng khách (làm tròn); tổng 0 → 0. */
  percent: number;
  target: CustomerStatusTarget | null;
}

export interface BreakdownRow {
  kind: "item" | "other" | "none";
  /** Tên PIC / nguồn (kind = "item"). */
  label: string | null;
  count: number;
}

export interface CustomerSummary {
  total: number;
  /** Khách có ngày tạo nằm trong kỳ. */
  newInPeriod: number;
  statuses: CustomerStatusRow[];
  byPic: BreakdownRow[];
  bySource: BreakdownRow[];
}

/** Số nhóm hiện ở phần tách theo PIC / Nguồn lead; phần còn lại gom vào "Khác". */
export const CUSTOMER_BREAKDOWN_TOP = 5;

const percentOf = (n: number, total: number): number => (total > 0 ? Math.round((n / total) * 100) : 0);

/** Khách khớp bộ lọc Team (theo PIC — khách chưa có PIC bị loại khi đang lọc team) và bộ lọc Khách. */
export const isCustomerInScope = (c: Pick<CustomerFacts, "id" | "ownerId">, f: CeoFilters): boolean =>
  inTeam(c.ownerId, f) && (f.customerId === null || c.id === f.customerId);

/** Top N nhóm nhiều khách nhất (bằng nhau → theo tên), phần còn lại gom "Khác", thêm "Chưa có …" khi n > 0. */
export function topBreakdown(values: readonly (string | null)[], top = CUSTOMER_BREAKDOWN_TOP): BreakdownRow[] {
  const counts = new Map<string, { label: string; count: number }>();
  let none = 0;
  for (const v of values) {
    const label = v?.trim() ?? "";
    if (!label) {
      none++;
      continue;
    }
    const key = catalogKey(label);
    const cur = counts.get(key);
    if (cur) cur.count++;
    else counts.set(key, { label, count: 1 });
  }
  const sorted = [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "vi"));
  const rows: BreakdownRow[] = sorted.slice(0, top).map((g) => ({ kind: "item", label: g.label, count: g.count }));
  const other = sorted.slice(top).reduce((s, g) => s + g.count, 0);
  if (other > 0) rows.push({ kind: "other", label: null, count: other });
  if (none > 0) rows.push({ kind: "none", label: null, count: none });
  return rows;
}

/**
 * HÀM CHUNG của khối Khách hàng: tổng khách hiện có (không theo kỳ), khách mới trong kỳ (ngày tạo trong [from, to]), số khách theo
 * trạng thái hồ sơ (nhiều space CRM → GỘP theo tên trạng thái; thứ tự theo danh mục của space tạo sớm nhất, rồi các space sau),
 * tách theo PIC / Nguồn lead. Dòng "Chưa có trạng thái" chỉ có khi n > 0 → tổng các dòng luôn = tổng khách.
 * Trạng thái ngừng dùng chỉ hiện khi còn khách. Link mở danh sách ở space tạo sớm nhất có trạng thái cùng tên.
 */
export function summarizeCustomers(
  customers: readonly CustomerFacts[],
  catalog: readonly ProfileStatusItem[],
  spaces: readonly CrmSpaceFacts[],
  f: CeoFilters,
): CustomerSummary {
  const spaceRank = new Map([...spaces].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).map((s, i) => [s.id, i]));
  const rankOf = (spaceId: string) => spaceRank.get(spaceId) ?? Number.MAX_SAFE_INTEGER;
  const items = catalog
    .filter((s) => spaceRank.has(s.spaceId))
    .sort((a, b) => rankOf(a.spaceId) - rankOf(b.spaceId) || a.order - b.order || a.name.localeCompare(b.name));

  const statusKey = new Map<string, string>();
  const groups = new Map<string, { row: CustomerStatusRow; active: boolean }>();
  for (const s of items) {
    const key = catalogKey(s.name);
    statusKey.set(s.id, key);
    const g = groups.get(key);
    if (g) g.active ||= s.active;
    else
      groups.set(key, {
        row: { key, name: s.name, color: s.color, count: 0, percent: 0, target: { spaceId: s.spaceId, statusId: s.id } },
        active: s.active,
      });
  }

  const seen = new Set<string>();
  const inScope: CustomerFacts[] = [];
  for (const c of customers) {
    if (seen.has(c.id) || !spaceRank.has(c.spaceId) || !isCustomerInScope(c, f)) continue;
    seen.add(c.id);
    inScope.push(c);
  }

  let none = 0;
  let newInPeriod = 0;
  for (const c of inScope) {
    if (c.createdYmd >= f.from && c.createdYmd <= f.to) newInPeriod++;
    const g = c.statusId ? groups.get(statusKey.get(c.statusId) ?? "") : undefined;
    if (g) g.row.count++;
    else none++;
  }
  const total = inScope.length;
  const statuses = [...groups.values()].filter((g) => g.active || g.row.count > 0).map((g) => ({ ...g.row, percent: percentOf(g.row.count, total) }));
  if (none > 0) {
    const first = [...spaceRank.entries()].find(([, rank]) => rank === 0)?.[0];
    statuses.push({
      key: NONE_STATUS,
      name: null,
      color: null,
      count: none,
      percent: percentOf(none, total),
      target: first ? { spaceId: first, statusId: NONE_STATUS } : null,
    });
  }
  return {
    total,
    newInPeriod,
    statuses,
    byPic: topBreakdown(inScope.map((c) => (c.ownerId ? (c.ownerName ?? c.ownerId) : null))),
    bySource: topBreakdown(inScope.map((c) => c.sourceName)),
  };
}

/** Link danh sách Khách hàng của space, lọc 1 trạng thái hồ sơ (?st=<id> | ?st=none — codec OGS-133). */
export function customerStatusHref(target: CustomerStatusTarget): string {
  const codec = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set() });
  const base = codec.parse(new URLSearchParams());
  const params = codec.write({ ...base, status: [target.statusId === NONE_STATUS ? NONE_FILTER : target.statusId] });
  return `/spaces/${encodeURIComponent(target.spaceId)}/customers?${params.toString()}`;
}

// ---------- Thẻ + trang ----------

/** Lý do "Chưa có" của 1 thẻ — khoá dịch common.ceo.<khoá> (OGS-135: giao diện không hiện câu tiếng Việt viết cứng). */
export type CeoReasonKey = "CEO_NO_SPACE_REASON" | "CEO_NO_REVIEW_REASON";

/** Kết quả 1 thẻ: số (0 thật vẫn là 0) hoặc "Chưa có" kèm lý do (`reason` tiếng Việt cho CSV / lỗi action; `reasonKey` cho giao diện). */
export type CardResult = { available: true; ids: string[] } | { available: false; reason: string; reasonKey: CeoReasonKey };

/** Chữ hiện trên thẻ: không có nguồn → "Chưa có", KHÔNG hiện 0. */
export function cardValueText(r: CardResult): string {
  return r.available ? r.ids.length.toLocaleString("vi-VN") : CEO_NOT_AVAILABLE;
}

export interface PageSlice<T> {
  items: T[];
  page: number;
  pageCount: number;
  total: number;
}

/** Cắt trang (trang vượt quá → trang cuối; danh sách rỗng → trang 1). */
export function paginate<T>(items: readonly T[], page: number, size = CEO_PAGE_SIZE): PageSlice<T> {
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  return { items: items.slice((p - 1) * size, p * size), page: p, pageCount, total: items.length };
}

/** "hh:mm" giờ VN. */
export function vnClock(at: Date): string {
  const d = new Date(at.getTime() + 7 * 60 * 60 * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

// ---------- Dòng danh sách + CSV ----------

export interface CeoListRow {
  id: string;
  /** Mã (KEY-12) — dự án chưa có mã thì null. */
  code: string | null;
  title: string;
  spaceName: string;
  picName: string | null;
  /** Hạn (YYYY-MM-DD) — dự án: ngày kết thúc. */
  due: Ymd | null;
  status: string;
  href: string;
}

export const CEO_CSV_HEADER = ["Mã", "Tên", "Space", "PIC", "Hạn", "Trạng thái", "Link"] as const;
const FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(value: string | null): string {
  const text = value ?? "";
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** CSV (chưa có BOM — client thêm khi tải). Chặn chèn công thức Excel. `origin` = gốc URL để link mở được ngoài app. */
export function ceoCsv(rows: readonly CeoListRow[], origin = ""): string {
  const lines = [CEO_CSV_HEADER.map((h) => csvCell(h)).join(",")];
  for (const r of rows) {
    lines.push(
      [r.code, r.title, r.spaceName, r.picName, r.due ? fmtYmd(r.due) : "", r.status, `${origin}${r.href}`].map(csvCell).join(","),
    );
  }
  return lines.join("\r\n");
}

export const ceoCsvFilename = (kind: CeoListKind, q: CeoPeriod): string => `tong-quan-ceo-${kind}-${q.from}_${q.to}.csv`;

/** Nhãn trạng thái việc. */
export const TASK_STATUS_LABEL: Readonly<Record<string, string>> = {
  TODO: "Cần làm",
  IN_PROGRESS: "Đang làm",
  IN_REVIEW: "Chờ duyệt",
  BLOCKED: "Bị chặn",
  DONE: "Xong",
  CANCELLED: "Hủy",
};
