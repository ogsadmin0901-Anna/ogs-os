// Tổng quan CEO – tab Điều hành (OGS-36, spec 03.1) — luật THUẦN (không db), dùng chung trang, server action, CSV và test.
// Thẻ, danh sách chung và Xuất CSV đi qua CÙNG 1 hàm chọn ID (selectCardIds) → số trên thẻ luôn = số dòng danh sách = số dòng CSV.
// Truy vấn DB (src/lib/ceo/ceo-queries.ts) chỉ thu hẹp ứng viên theo cùng điều kiện; quyết định cuối cùng nằm ở đây.
// Test: ceo-overview-model.test.ts.

import { addDays, isYmd, type Ymd } from "@/lib/calendar-time";
import { deadlineBucket } from "@/components/my-tasks/my-work-groups";
import { dealOutcome } from "@/lib/crm/deal-outcome";

/** Quyền mới "Xem Tổng quan CEO" (catalog RBAC). Admin hệ thống luôn có (bypass của can()). */
export const CEO_PERMISSION = "ceo.view" as const;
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

export const ceoOverviewHref = (q: Pick<CeoQuery, "from" | "to" | "team" | "customer">) =>
  `${CEO_PATH}?${ceoQueryString({ from: q.from, to: q.to, team: q.team, customer: q.customer })}`;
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

// ---------- Thẻ + trang ----------

/** Kết quả 1 thẻ: số (0 thật vẫn là 0) hoặc "Chưa có" kèm lý do. */
export type CardResult = { available: true; ids: string[] } | { available: false; reason: string };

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
