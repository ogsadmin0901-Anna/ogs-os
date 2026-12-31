import type { PermissionKey } from "@/lib/rbac/catalog";
import { parseV63Roles, v63HasRole, type V63RoleInput } from "@/lib/rbac/v63-model";

// Phiếu OT V6.3 (OGS-195, W39 / W40) — luật THUẦN, dùng chung máy chủ / màn hình / test (ot-model.test.ts).
//  - Chỉ Commercial Staff gửi. Duyệt lần lượt: Manager cùng team V6.3 (mgr) → People (hr) → CEO (ceo) → Đã duyệt.
//  - Trả sửa ở cấp nào cũng về người gửi (lý do bắt buộc); gửi lại → duyệt lại từ Manager.
//  - Giờ do máy chủ tính: (Đến giờ − Từ giờ) phút / 60, làm tròn 2 số lẻ. Đến giờ ≤ Từ giờ bị chặn (OT qua nửa đêm tách 2 phiếu).
//  - Kỳ = tháng dương lịch theo ngày OT ("YYYY-MM"). Kỳ đã khoá (có bản chốt attendance_periods) → không gửi / sửa / duyệt / trả sửa.
//  - KHÔNG có tiền OT ở đâu cả (màn, file, API).

export const OT_TYPES = ["weekday", "weekend", "holiday"] as const;
export type OtType = (typeof OT_TYPES)[number];

export const OT_STATUSES = ["pending_mgr", "pending_hr", "pending_ceo", "approved", "returned"] as const;
export type OtStatus = (typeof OT_STATUSES)[number];

export const OT_PENDING_STATUSES: readonly OtStatus[] = ["pending_mgr", "pending_hr", "pending_ceo"];

export const OT_LEVELS = ["mgr", "hr", "ceo"] as const;
export type OtLevel = (typeof OT_LEVELS)[number];

export type OtDecision = "approved" | "returned";

export const OT_DESCRIPTION_MAX = 2000;
export const OT_REASON_MAX = 1000;
/** Tối đa số phiếu mỗi lần duyệt / trả sửa theo lô. */
export const OT_BATCH_MAX = 200;

export const isOtType = (v: unknown): v is OtType => typeof v === "string" && (OT_TYPES as readonly string[]).includes(v);
export const isOtStatus = (v: unknown): v is OtStatus => typeof v === "string" && (OT_STATUSES as readonly string[]).includes(v);

// ---------- Câu báo của máy chủ (màn hình hiện nguyên câu) ----------

export const OT_MSG = {
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
  dateInvalid: "Ngày OT không hợp lệ",
  fromInvalid: "Từ giờ không hợp lệ (dạng giờ:phút)",
  toInvalid: "Đến giờ không hợp lệ (dạng giờ:phút)",
  toNotAfterFrom: "Đến giờ phải sau Từ giờ. OT qua nửa đêm thì tách thành 2 phiếu",
  typeInvalid: "Chọn Loại OT: Ngày thường, T7 CN hoặc Lễ",
  descriptionRequired: "Nhập Nội dung công việc",
  descriptionTooLong: "Nội dung công việc tối đa {max} ký tự",
  overlap: "Trùng giờ với phiếu OT {codes} của bạn cùng ngày",
  noManager: "Chưa có Manager duyệt, liên hệ People",
  periodLocked: "Kỳ {period} đã khoá, không gửi, sửa hay duyệt phiếu OT trong kỳ này được",
  notFound: "Không tìm thấy phiếu OT",
  notReturned: "Chỉ sửa và gửi lại được phiếu đang Trả sửa",
  pickRows: "Chọn ít nhất 1 phiếu OT",
  tooManyRows: "Mỗi lần duyệt tối đa {max} phiếu OT",
  decisionInvalid: "Thiếu quyết định Duyệt hoặc Trả sửa",
  reasonRequired: "Nhập lý do trả sửa",
  reasonTooLong: "Lý do trả sửa tối đa {max} ký tự",
  batchWrongLevel: "Không đúng cấp duyệt của bạn: {codes}. Không phiếu nào được đổi",
  batchLocked: "Phiếu thuộc kỳ đã khoá: {codes}. Không phiếu nào được đổi",
  batchChanged: "Phiếu đã đổi trạng thái, tải lại rồi thử lại: {codes}. Không phiếu nào được đổi",
  periodInvalid: "Kỳ không hợp lệ (dạng YYYY-MM)",
  departmentInvalid: "Bộ phận không hợp lệ",
  periodAlreadyLocked: "Kỳ {period} đã khoá rồi",
  periodFuture: "Chưa tới kỳ {period}, chưa khoá được",
  periodEmpty: "Kỳ {period} không có nhân viên nào để khoá",
  exportFailed: "Không tạo được file Excel, thử lại sau hoặc báo quản trị Ogs OS",
} as const;

/** Điền {tên} trong câu báo. */
export function otMsg(template: string, values: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}

/** 500 chỉ dùng khi tạo file Excel lỗi (OGS-233) — kèm câu báo rõ thay vì câu chung. */
export type OtErrorStatus = 400 | 403 | 404 | 409 | 500;

/** Lỗi nghiệp vụ OT → API trả { error: code, message } với mã HTTP `status`. */
export class OtError extends Error {
  constructor(
    readonly status: OtErrorStatus,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// ---------- Quyền (máy chủ kiểm cả vai V6.3 lẫn khoá quyền) ----------

export interface OtActorFacts {
  /** Vai V6.3 đang giữ — 1 mã hoặc danh sách (OGS-329, vai chính đứng đầu). */
  role: V63RoleInput;
  has: (perm: PermissionKey) => boolean;
}

/**
 * Gửi / sửa và gửi lại: chỉ Commercial Staff. Vai gộp (OGS-226) tính theo vai đơn bên trong (v63HasRole). Manager, CEO, Finance, People,
 * Admin, người chưa có vai → không. OGS-272 (Thiên An 26/12): Quản lý kinh doanh KHÔNG gửi OT — kể cả người chuyển từ vai salesops sang.
 */
export function canSubmitOt(a: OtActorFacts): boolean {
  return v63HasRole(a.role, "staff") && a.has("ot.submit");
}

/**
 * Cấp duyệt của người bấm: Manager → mgr, People → hr, CEO → ceo; vai khác / thiếu khoá → null. OGS-329 (nhiều vai): mỗi lượt duyệt chỉ
 * ở 1 cấp — lấy cấp của vai đứng trước trong danh sách (vai chính trước), vd Tài chính & Nhân sự + Quản lý kinh doanh → hr.
 */
export function approveLevelOf(a: OtActorFacts): OtLevel | null {
  if (!a.has("ot.approve")) return null;
  for (const role of parseV63Roles(a.role)) {
    if (v63HasRole(role, "mgr")) return "mgr";
    if (v63HasRole(role, "ppl")) return "hr";
    if (v63HasRole(role, "ceo")) return "ceo";
  }
  return null;
}

/** Báo cáo + xuất Excel: chỉ People và CEO. */
export function canViewOtReport(a: OtActorFacts): boolean {
  return (v63HasRole(a.role, "ppl") || v63HasRole(a.role, "ceo")) && a.has("ot.report");
}

/**
 * Sửa Cài đặt chấm công — quy tắc tính công + ngày nghỉ lễ (OGS-246): CEO và vai Nhân sự / Tài chính & Nhân sự (finppl có vai ppl bên
 * trong), cần khoá ot.report như xem Báo cáo. Xem tab Cài đặt = ai xem được Báo cáo (canViewOtReport).
 */
export function canEditAttendanceSettings(a: OtActorFacts): boolean {
  return (v63HasRole(a.role, "ppl") || v63HasRole(a.role, "ceo")) && a.has("ot.report");
}

/** Khoá kỳ: chỉ People. */
export function canLockOtPeriod(a: OtActorFacts): boolean {
  return v63HasRole(a.role, "ppl") && a.has("ot.period.lock");
}

// ---------- Trạng thái / cấp ----------

/** Cấp đang chờ của trạng thái; Đã duyệt / Trả sửa → null. */
export function levelOfStatus(status: string): OtLevel | null {
  if (status === "pending_mgr") return "mgr";
  if (status === "pending_hr") return "hr";
  if (status === "pending_ceo") return "ceo";
  return null;
}

export function pendingStatusOf(level: OtLevel): OtStatus {
  return level === "mgr" ? "pending_mgr" : level === "hr" ? "pending_hr" : "pending_ceo";
}

/** Trạng thái sau khi cấp `level` duyệt: mgr → Chờ HR, hr → Chờ CEO, ceo → Đã duyệt. */
export function statusAfterApprove(level: OtLevel): OtStatus {
  return level === "mgr" ? "pending_hr" : level === "hr" ? "pending_ceo" : "approved";
}

// ---------- Giờ / ngày / kỳ ----------

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/;

/** "HH:MM" (chấp nhận "HH:MM:00") → số phút trong ngày; sai → null. */
export function parseClock(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const m = CLOCK_RE.exec(raw.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function formatClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Cột TIME của DB (Prisma trả Date ngày 1970-01-01 UTC) ↔ số phút. */
export function clockToDate(minutes: number): Date {
  return new Date(Date.UTC(1970, 0, 1, Math.floor(minutes / 60), minutes % 60));
}

export function dateToClock(d: Date): number {
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** Số giờ OT: phút / 60, làm tròn 2 số lẻ. */
export function otHoursOf(fromMin: number, toMin: number): number {
  return Math.round(((toMin - fromMin) / 60) * 100) / 100;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" (ngày có thật, năm 2000–2100) → Date UTC-midnight (như cột DATE); sai → null. */
export function parseOtDate(raw: unknown): Date | null {
  if (typeof raw !== "string") return null;
  const m = DATE_RE.exec(raw.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date : null;
}

export function ymdOfDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Kỳ "YYYY-MM" của ngày OT. */
export function periodOfDate(d: Date): string {
  return d.toISOString().slice(0, 7);
}

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** "YYYY-MM" (năm 2000–2100) → giữ nguyên; sai → null. */
export function parsePeriod(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  const m = PERIOD_RE.exec(v);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 2000 && y <= 2100 ? v : null;
}

/** Khoảng ngày OT của kỳ: [đầu tháng, đầu tháng sau). */
export function periodBounds(period: string): { gte: Date; lt: Date } {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) };
}

// ---------- Form gửi OT ----------

export interface OtInput {
  otDate: Date;
  fromMin: number;
  toMin: number;
  otType: OtType;
  description: string;
}

export type OtInputResult = { ok: true; value: OtInput; hours: number } | { ok: false; message: string };

/**
 * Kiểm form gửi / sửa OT (5 ô: ot_date, from_time, to_time, ot_type, description). Trường "hours" client gửi kèm bị BỎ QUA — giờ
 * luôn do máy chủ tính.
 */
export function validateOtInput(body: unknown): OtInputResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: OT_MSG.bodyInvalid };
  const b = body as Record<string, unknown>;
  const otDate = parseOtDate(b.ot_date);
  if (!otDate) return { ok: false, message: OT_MSG.dateInvalid };
  const fromMin = parseClock(b.from_time);
  if (fromMin === null) return { ok: false, message: OT_MSG.fromInvalid };
  const toMin = parseClock(b.to_time);
  if (toMin === null) return { ok: false, message: OT_MSG.toInvalid };
  if (toMin <= fromMin) return { ok: false, message: OT_MSG.toNotAfterFrom };
  if (!isOtType(b.ot_type)) return { ok: false, message: OT_MSG.typeInvalid };
  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (!description) return { ok: false, message: OT_MSG.descriptionRequired };
  if (description.length > OT_DESCRIPTION_MAX) return { ok: false, message: otMsg(OT_MSG.descriptionTooLong, { max: OT_DESCRIPTION_MAX }) };
  return { ok: true, value: { otDate, fromMin, toMin, otType: b.ot_type, description }, hours: otHoursOf(fromMin, toMin) };
}

/** Mã các phiếu (cùng người, cùng ngày) có khoảng giờ giao với [fromMin, toMin). Chạm mép (18:00–20:00 và 20:00–21:00) không tính. */
export function overlappingCodes(
  others: readonly { code: string; fromMin: number; toMin: number }[],
  fromMin: number,
  toMin: number,
): string[] {
  return others.filter((o) => o.fromMin < toMin && fromMin < o.toMin).map((o) => o.code);
}

/** Mã phiếu thứ n: OT-000001. */
export function otCodeOf(n: number): string {
  return `OT-${String(n).padStart(6, "0")}`;
}

// ---------- Duyệt / trả sửa theo lô ----------

export interface OtDecideInput {
  ids: string[];
  decision: OtDecision;
  reason: string | null;
}

export type OtDecideParse = { ok: true; value: OtDecideInput } | { ok: false; message: string };

/** Thân yêu cầu duyệt lô: { ids: string[], decision: "approve" | "return", reason }. Trả sửa mà lý do trống → lỗi (API 400). */
export function parseDecideInput(body: unknown): OtDecideParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: OT_MSG.bodyInvalid };
  const b = body as Record<string, unknown>;
  const decision = b.decision === "approve" ? "approved" : b.decision === "return" ? "returned" : null;
  if (!decision) return { ok: false, message: OT_MSG.decisionInvalid };
  if (!Array.isArray(b.ids) || b.ids.some((id) => typeof id !== "string" || id.length === 0 || id.length > 40)) {
    return { ok: false, message: OT_MSG.bodyInvalid };
  }
  const ids = [...new Set(b.ids as string[])];
  if (ids.length === 0) return { ok: false, message: OT_MSG.pickRows };
  if (ids.length > OT_BATCH_MAX) return { ok: false, message: otMsg(OT_MSG.tooManyRows, { max: OT_BATCH_MAX }) };
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (decision === "returned") {
    if (!reason) return { ok: false, message: OT_MSG.reasonRequired };
    if (reason.length > OT_REASON_MAX) return { ok: false, message: otMsg(OT_MSG.reasonTooLong, { max: OT_REASON_MAX }) };
  }
  return { ok: true, value: { ids, decision, reason: decision === "returned" ? reason : null } };
}

export interface OtBatchRow {
  id: string;
  code: string;
  status: string;
  period: string;
  /** Team V6.3 hiện tại của người gửi (chỉ dùng ở cấp Manager). */
  userTeamId: string | null;
}

export type OtBatchCheck = { ok: true } | { ok: false; status: 403 | 409; code: string; message: string; codes: string[] };

/**
 * Kiểm cả lô trước khi đổi (tất cả hoặc không gì cả). Dòng lỗi:
 *  - không đúng cấp: phiếu đang chờ cấp khác, hoặc (cấp Manager) người gửi không thuộc team mình quản lý → 403;
 *  - thuộc kỳ đã khoá → 409;
 *  - đã Đã duyệt / Trả sửa hoặc không còn → 409.
 * Có lỗi không đúng cấp → báo lỗi đó trước (403); còn lại báo kỳ khoá rồi đổi trạng thái.
 */
export function checkOtBatch(input: {
  ids: readonly string[];
  rows: readonly OtBatchRow[];
  level: OtLevel;
  lockedPeriods: ReadonlySet<string>;
  /** Team V6.3 Manager được duyệt (chỉ cấp mgr). */
  managerTeamIds?: ReadonlySet<string>;
}): OtBatchCheck {
  const byId = new Map(input.rows.map((r) => [r.id, r]));
  const wrong: string[] = [];
  const locked: string[] = [];
  const changed: string[] = [];
  for (const id of input.ids) {
    const row = byId.get(id);
    if (!row) {
      changed.push(id);
      continue;
    }
    const rowLevel = levelOfStatus(row.status);
    if (!rowLevel) changed.push(row.code);
    else if (rowLevel !== input.level) wrong.push(row.code);
    else if (input.level === "mgr" && !(row.userTeamId && input.managerTeamIds?.has(row.userTeamId))) wrong.push(row.code);
    else if (input.lockedPeriods.has(row.period)) locked.push(row.code);
  }
  if (wrong.length) return { ok: false, status: 403, code: "ot_wrong_level", message: otMsg(OT_MSG.batchWrongLevel, { codes: wrong.join(", ") }), codes: wrong };
  if (locked.length) return { ok: false, status: 409, code: "ot_period_locked", message: otMsg(OT_MSG.batchLocked, { codes: locked.join(", ") }), codes: locked };
  if (changed.length) return { ok: false, status: 409, code: "ot_changed", message: otMsg(OT_MSG.batchChanged, { codes: changed.join(", ") }), codes: changed };
  return { ok: true };
}

// ---------- Báo cáo ----------

export interface OtHourSums {
  weekday: number;
  weekend: number;
  holiday: number;
}

const toCents = (h: number) => Math.round(h * 100);

/** Tổng giờ phiếu ĐÃ DUYỆT theo người (cộng theo phần trăm giờ để không lệch số lẻ). Phiếu đang chờ / trả sửa không tính. */
export function sumApprovedHours(rows: readonly { userId: string; otType: string; hours: number; status: string }[]): Map<string, OtHourSums> {
  const cents = new Map<string, { weekday: number; weekend: number; holiday: number }>();
  for (const r of rows) {
    if (r.status !== "approved" || !isOtType(r.otType)) continue;
    const cur = cents.get(r.userId) ?? { weekday: 0, weekend: 0, holiday: 0 };
    cur[r.otType] += toCents(r.hours);
    cents.set(r.userId, cur);
  }
  return new Map([...cents].map(([k, v]) => [k, { weekday: v.weekday / 100, weekend: v.weekend / 100, holiday: v.holiday / 100 }]));
}

/** Số phiếu đang chờ (Chờ Manager / HR / CEO) theo người. */
export function pendingCountByUser(rows: readonly { userId: string; status: string }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) if (levelOfStatus(r.status)) out.set(r.userId, (out.get(r.userId) ?? 0) + 1);
  return out;
}

/**
 * Tổng giờ phiếu ĐANG CHỜ (Chờ Manager / HR / CEO) của những người trong `userIds` (OGS-343 — thẻ «Chờ duyệt: Y giờ» Tab 6 CEO). Cùng tập
 * người với pendingCountByUser của báo cáo (dòng báo cáo chỉ đếm phiếu chờ của nhân viên có trong báo cáo). Cộng theo phần trăm giờ.
 */
export function pendingHoursOf(rows: readonly { userId: string; hours: number; status: string }[], userIds: ReadonlySet<string>): number {
  let cents = 0;
  for (const r of rows) if (levelOfStatus(r.status) && userIds.has(r.userId)) cents += toCents(r.hours);
  return cents / 100;
}

export function totalHours(s: OtHourSums): number {
  return (toCents(s.weekday) + toCents(s.weekend) + toCents(s.holiday)) / 100;
}

/** Bộ phận + mọi bộ phận con (Sơ đồ tổ chức). Dừng nếu cây cũ có vòng lặp. */
export function departmentSubtree(rootId: string, parentOf: ReadonlyMap<string, string | null>): Set<string> {
  const children = new Map<string, string[]>();
  for (const [id, parent] of parentOf) if (parent) children.set(parent, [...(children.get(parent) ?? []), id]);
  const out = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}

/**
 * Dòng báo cáo (1 nhân viên). OGS-246: Công chuẩn, Công thực tế, Ngày PC cơm tính theo Quy tắc tính công (kỳ đã khoá: số trong bản chốt,
 * bản chốt cũ chưa có số → null "Chưa có"). Nghỉ phép, Nghỉ không phép, Ngày còn trống vẫn null. Không có cột tiền.
 */
export interface OtReportRow {
  /** Khoá dòng = hr_employee.id. */
  emp_key: string;
  /** Mã nhân viên trong hồ sơ HR (EMP001 / FL001); chưa có → null (vẫn xuất dòng). */
  emp_id: string | null;
  name: string;
  department: string | null;
  std_days: number | null;
  worked_days: number | null;
  paid_leave: number | null;
  unpaid_leave: number | null;
  meal_days: number | null;
  blank_days: number | null;
  ot_weekday_h: number;
  ot_weekend_h: number;
  ot_holiday_h: number;
  ot_total_h: number;
  pending_count: number;
}

export interface OtReportEmployee {
  id: string;
  code: string | null;
  fullName: string;
  userId: string | null;
  departmentName: string | null;
}

/** So Emp_ID: có mã trước, mã so theo số tự nhiên (EMP002 < EMP010); trùng / trống → theo tên. */
export function compareReportRows(a: Pick<OtReportRow, "emp_id" | "name">, b: Pick<OtReportRow, "emp_id" | "name">): number {
  if (a.emp_id && !b.emp_id) return -1;
  if (!a.emp_id && b.emp_id) return 1;
  const byCode = (a.emp_id ?? "").localeCompare(b.emp_id ?? "", "en", { numeric: true, sensitivity: "base" });
  return byCode || a.name.localeCompare(b.name, "vi");
}

/** Số công của 1 nhân viên (null = "Chưa có"). */
export interface OtDaySums {
  std: number | null;
  worked: number | null;
  meal: number | null;
}

/**
 * Dựng dòng báo cáo: mỗi nhân viên 1 dòng, xếp theo Emp_ID. Giờ OT lấy từ `sums` (kỳ đang mở: tính từ phiếu Đã duyệt; kỳ đã khoá:
 * bản chốt — khoá theo emp_key) — `sumsBy` chọn khoá tra (userId hay employee id). Phiếu đang chờ tính theo userId.
 * Số công (OGS-246) tra `days` theo `sumsBy` như giờ OT; không có (vd hồ sơ chưa gắn tài khoản) → `missingDays` (kỳ mở: công chuẩn
 * của kỳ, công thực tế / PC cơm = 0), không truyền → null ("Chưa có").
 */
export function buildReportRows(input: {
  employees: readonly OtReportEmployee[];
  sums: ReadonlyMap<string, OtHourSums>;
  sumsBy: "user" | "employee";
  pending: ReadonlyMap<string, number>;
  days?: ReadonlyMap<string, OtDaySums>;
  missingDays?: OtDaySums;
}): OtReportRow[] {
  const zero: OtHourSums = { weekday: 0, weekend: 0, holiday: 0 };
  const noDays: OtDaySums = input.missingDays ?? { std: null, worked: null, meal: null };
  const rows = input.employees.map((e): OtReportRow => {
    const key = input.sumsBy === "employee" ? e.id : e.userId;
    const s = (key && input.sums.get(key)) || zero;
    const d = (key && input.days?.get(key)) || noDays;
    return {
      emp_key: e.id,
      emp_id: e.code?.trim() || null,
      name: e.fullName,
      department: e.departmentName,
      std_days: d.std,
      worked_days: d.worked,
      paid_leave: null,
      unpaid_leave: null,
      meal_days: d.meal,
      blank_days: null,
      ot_weekday_h: s.weekday,
      ot_weekend_h: s.weekend,
      ot_holiday_h: s.holiday,
      ot_total_h: totalHours(s),
      pending_count: (e.userId && input.pending.get(e.userId)) || 0,
    };
  });
  return rows.sort(compareReportRows);
}

// ---------- Excel (tab 05 Timesheet Import của HR Master) ----------

export const OT_EXPORT_SHEET = "Timesheet Import";

/** Đúng 12 cột, đúng thứ tự và chữ của tab 05 Timesheet Import (Anna 21/12). KHÔNG có cột tiền. */
export const OT_EXPORT_COLUMNS = [
  "Kỳ / Period",
  "Emp_ID",
  "Họ tên / Name",
  "Công chuẩn / Std days",
  "Công thực tế / Worked days",
  "Nghỉ phép / Paid leave",
  "Nghỉ không phép / Unpaid leave",
  "Ngày PC cơm / Meal days",
  "Giờ OT ngày thường",
  "Giờ OT T7, CN",
  "Giờ OT lễ",
  "Ngày còn trống / Blank days",
] as const;

export type OtExportCell = string | number | null;

/** 1 dòng Excel: Công chuẩn, Công thực tế, Ngày PC cơm có số (OGS-246); Nghỉ phép, Nghỉ không phép, Ngày còn trống để trống (null). */
export function exportRowOf(period: string, row: OtReportRow): OtExportCell[] {
  return [
    period,
    row.emp_id,
    row.name,
    row.std_days,
    row.worked_days,
    row.paid_leave,
    row.unpaid_leave,
    row.meal_days,
    row.ot_weekday_h,
    row.ot_weekend_h,
    row.ot_holiday_h,
    row.blank_days,
  ];
}

export function exportFileName(period: string): string {
  return `Timesheet-Import-${period}.xlsx`;
}

// ---------- Dữ liệu API (snake_case — dùng chung web + App) ----------

export interface OtRequestApi {
  id: string;
  code: string;
  /** "YYYY-MM-DD" */
  ot_date: string;
  /** "HH:MM" */
  from_time: string;
  to_time: string;
  hours: number;
  ot_type: OtType;
  description: string;
  status: OtStatus;
  return_reason: string | null;
  department: string | null;
  user_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface OtRequestRowLike {
  id: string;
  code: string;
  otDate: Date;
  fromTime: Date;
  toTime: Date;
  hours: number | { toString(): string };
  otType: string;
  description: string;
  status: string;
  returnReason: string | null;
  department: string | null;
  createdAt: Date;
  updatedAt: Date;
  user?: { name: string | null } | null;
}

export function toOtRequestApi(r: OtRequestRowLike): OtRequestApi {
  return {
    id: r.id,
    code: r.code,
    ot_date: ymdOfDate(r.otDate),
    from_time: formatClock(dateToClock(r.fromTime)),
    to_time: formatClock(dateToClock(r.toTime)),
    hours: Number(String(r.hours)),
    ot_type: isOtType(r.otType) ? r.otType : "weekday",
    description: r.description,
    status: isOtStatus(r.status) ? r.status : "pending_mgr",
    return_reason: r.returnReason,
    department: r.department,
    user_name: r.user?.name ?? null,
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  };
}

/** Số liệu báo cáo dùng cho Excel (12 cột) — không có số vào trễ. */
export interface OtReportData {
  period: string;
  /** Kỳ đã khoá (đọc từ bản chốt). */
  locked: boolean;
  /** "all" hoặc id Bộ phận. */
  department: string;
  rows: OtReportRow[];
  /** Tổng phiếu đang chờ trong kỳ (theo bộ lọc). */
  pending_total: number;
  /** Công chuẩn kỳ theo quy tắc (OGS-246) — kỳ đã khoá: số gặp nhiều nhất trong bản chốt (null nếu bản chốt cũ chưa có). */
  std_days: number | null;
  /** Kỳ đang mở có ngày lễ Chưa xác nhận (trong kỳ, hoặc chưa có ngày cùng năm) → màn hiện ghi chú. Kỳ đã khoá luôn false. */
  holiday_unconfirmed: boolean;
}

export interface OtReportApi extends OtReportData {
  /** Số lần vào trễ trong kỳ (OGS-193): đếm từ attendance_logs của người đang lọc. KHÔNG xuất Excel. */
  late_count: number;
}

// ---------- 4 thẻ trên báo cáo (OGS-193) ----------

/** Số gặp nhiều nhất (bỏ null); bằng lượt thì lấy số lớn hơn. Không có số nào → null ("Chưa có"). */
export function mostCommonValue(values: readonly (number | null)[]): number | null {
  const counts = new Map<number, number>();
  for (const v of values) if (v !== null && Number.isFinite(v)) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: number | null = null;
  let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount || (c === bestCount && best !== null && v > best)) {
      best = v;
      bestCount = c;
    }
  }
  return best;
}

export interface OtReportSummary {
  /** Công chuẩn kỳ = công chuẩn của kỳ (OGS-246); không có → std_days gặp nhiều nhất trong các dòng đang lọc; mọi dòng null → null. */
  std_days: number | null;
  /** Vào trễ trong kỳ (0 thật vẫn là 0). */
  late_count: number;
  /** Tổng giờ OT đã duyệt (hoặc bản chốt khi kỳ đã khoá) của các dòng đang lọc. */
  ot_approved_h: number;
  /** Phiếu OT đang chờ (Chờ Manager / HR / CEO). */
  pending_total: number;
}

export function reportSummaryOf(report: Pick<OtReportApi, "rows" | "late_count" | "pending_total"> & { std_days?: number | null }): OtReportSummary {
  return {
    std_days: report.std_days ?? mostCommonValue(report.rows.map((r) => r.std_days)),
    late_count: report.late_count,
    ot_approved_h: report.rows.reduce((cents, r) => cents + toCents(r.ot_total_h), 0) / 100,
    pending_total: report.pending_total,
  };
}
