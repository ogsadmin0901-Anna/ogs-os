import { parseClock, parseOtDate, ymdOfDate, formatClock, otMsg } from "@/lib/attendance/ot-model";
import { vnParts } from "@/lib/vn-time";

// Đề nghị chỉnh công (OGS-423) — luật THUẦN, dùng chung máy chủ / màn hình / test (attendance-correction-model.test.ts).
//  - Mọi nhân viên có hồ sơ + tài khoản gửi được, chỉ cho CHÍNH MÌNH, chỉ ngày ĐÃ QUA (trước hôm nay giờ VN).
//  - Bắt buộc: giờ vào + giờ ra đề nghị (ra sau vào), lý do, 1–5 file bằng chứng (ảnh jpg / png hoặc PDF).
//  - Duyệt 2 cấp: quản lý trực tiếp (Employee.managerId) → Nhân sự (vai ppl / finppl). Không qua CEO. Từ chối ở cấp nào cũng phải có lý
//    do. Người gửi không duyệt phiếu của chính mình. Nhân sự duyệt xong mới ghi giờ vào bảng chấm công; giờ gốc giữ trong phiếu + lịch sử.
//  - Cùng người, cùng ngày đã có phiếu đang chờ → chặn tạo phiếu trùng.

export const CORRECTION_STATUSES = ["pending_mgr", "pending_hr", "approved", "rejected"] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];
export const CORRECTION_PENDING: readonly CorrectionStatus[] = ["pending_mgr", "pending_hr"];

export type CorrectionLevel = "mgr" | "hr";
export type CorrectionAction = "submitted" | "approved" | "rejected";

export const CORRECTION_REASON_MAX = 1000;
export const EVIDENCE_MAX = 5;

export const isCorrectionStatus = (v: unknown): v is CorrectionStatus =>
  typeof v === "string" && (CORRECTION_STATUSES as readonly string[]).includes(v);

// i18n-ignore — câu gốc máy chủ trả (bảng dịch: src/i18n/server-error-sources.ts)
export const CORRECTION_MSG = {
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
  dateInvalid: "Ngày công không hợp lệ",
  dateNotPast: "Chỉ đề nghị chỉnh công cho ngày đã qua",
  checkInInvalid: "Giờ vào không hợp lệ (dạng giờ:phút)",
  checkOutInvalid: "Giờ ra không hợp lệ (dạng giờ:phút)",
  outNotAfterIn: "Giờ ra phải sau giờ vào",
  reasonRequired: "Nhập lý do đề nghị chỉnh công",
  reasonTooLong: "Lý do tối đa {max} ký tự",
  evidenceRequired: "Đính kèm ít nhất 1 file bằng chứng (ảnh jpg, png hoặc PDF)",
  evidenceTooMany: "Tối đa {max} file bằng chứng",
  evidenceInvalid: "File bằng chứng không hợp lệ hoặc đã dùng cho phiếu khác — tải lại file",
  duplicatePending: "Ngày {date} đã có đề nghị chỉnh công đang chờ duyệt",
  noProfile: "Bạn chưa có hồ sơ nhân viên — nhờ Nhân sự tạo hồ sơ trước khi đề nghị chỉnh công",
  periodLocked: "Kỳ {period} đã khoá, không chỉnh công ngày trong kỳ này được",
  notFound: "Không tìm thấy đề nghị chỉnh công",
  decisionInvalid: "Thiếu quyết định Duyệt hoặc Từ chối",
  rejectReasonRequired: "Nhập lý do từ chối",
  wrongLevel: "Đề nghị này không chờ bạn duyệt",
  own: "Không duyệt được đề nghị của chính mình",
  changed: "Đề nghị đã đổi trạng thái — tải lại rồi thử lại",
} as const;

// ---------- Giờ ----------

/** Giờ "HH:MM" (giờ VN) của ngày công "YYYY-MM-DD" → thời điểm UTC (VN = UTC+7). */
export function vnInstantOf(ymd: string, minutes: number): Date {
  const [y, m, d] = [Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)), Number(ymd.slice(8, 10))];
  return new Date(Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60) - 7 * 60 * 60 * 1000);
}

/** Thời điểm → "HH:MM" giờ VN; null → null. */
export function vnClockOf(d: Date | null | undefined): string | null {
  if (!d) return null;
  const p = vnParts(d);
  return formatClock(p.hour * 60 + p.minute);
}

// ---------- Form gửi ----------

export interface CorrectionInput {
  workDate: Date;
  ymd: string;
  checkInMin: number;
  checkOutMin: number;
  reason: string;
  evidenceKeys: string[];
}

export type CorrectionParse = { ok: true; value: CorrectionInput } | { ok: false; message: string };

/**
 * Danh sách khoá file bằng chứng (key R2 do /api/upload-attendance-evidence trả về). Bỏ trùng. Sai dạng → lỗi; ít hơn `min` / quá 5 → lỗi.
 */
export function parseEvidenceKeys(raw: unknown, min: number): { ok: true; value: string[] } | { ok: false; message: string } {
  if (raw === undefined || raw === null) raw = [];
  if (!Array.isArray(raw) || raw.some((k) => typeof k !== "string" || k.length === 0 || k.length > 400)) {
    return { ok: false, message: CORRECTION_MSG.evidenceInvalid };
  }
  const keys = [...new Set(raw as string[])];
  if (keys.length < min) return { ok: false, message: CORRECTION_MSG.evidenceRequired };
  if (keys.length > EVIDENCE_MAX) return { ok: false, message: otMsg(CORRECTION_MSG.evidenceTooMany, { max: EVIDENCE_MAX }) };
  return { ok: true, value: keys };
}

/** Kiểm form: { work_date, check_in, check_out, reason, evidence: string[] }. `todayYmd` = hôm nay giờ VN (chỉ nhận ngày trước đó). */
export function validateCorrectionInput(body: unknown, todayYmd: string): CorrectionParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: CORRECTION_MSG.bodyInvalid };
  const b = body as Record<string, unknown>;
  const workDate = parseOtDate(b.work_date);
  if (!workDate) return { ok: false, message: CORRECTION_MSG.dateInvalid };
  const ymd = ymdOfDate(workDate);
  if (ymd >= todayYmd) return { ok: false, message: CORRECTION_MSG.dateNotPast };
  const checkInMin = parseClock(b.check_in);
  if (checkInMin === null) return { ok: false, message: CORRECTION_MSG.checkInInvalid };
  const checkOutMin = parseClock(b.check_out);
  if (checkOutMin === null) return { ok: false, message: CORRECTION_MSG.checkOutInvalid };
  if (checkOutMin <= checkInMin) return { ok: false, message: CORRECTION_MSG.outNotAfterIn };
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (!reason) return { ok: false, message: CORRECTION_MSG.reasonRequired };
  if (reason.length > CORRECTION_REASON_MAX) return { ok: false, message: otMsg(CORRECTION_MSG.reasonTooLong, { max: CORRECTION_REASON_MAX }) };
  const evidence = parseEvidenceKeys(b.evidence, 1);
  if (!evidence.ok) return evidence;
  return { ok: true, value: { workDate, ymd, checkInMin, checkOutMin, reason, evidenceKeys: evidence.value } };
}

// ---------- Duyệt ----------

export function correctionLevelOf(status: string): CorrectionLevel | null {
  return status === "pending_mgr" ? "mgr" : status === "pending_hr" ? "hr" : null;
}

/** Manager duyệt → Chờ HR; HR duyệt → Đã duyệt. */
export function correctionStatusAfterApprove(level: CorrectionLevel): CorrectionStatus {
  return level === "mgr" ? "pending_hr" : "approved";
}

export interface CorrectionApproverFacts {
  userId: string;
  /** Có cấp Nhân sự theo vai (roleApproveLevelOf = "hr"). */
  isHr: boolean;
}

/** Cấp người bấm duyệt được phiếu này ngay bây giờ; null = không được (của chính mình, không phải quản lý trực tiếp, không phải HR…). */
export function correctionActLevel(
  row: { status: string; userId: string; managerUserId: string | null },
  actor: CorrectionApproverFacts,
): CorrectionLevel | null {
  if (row.userId === actor.userId) return null;
  const level = correctionLevelOf(row.status);
  if (level === "mgr") return row.managerUserId !== null && row.managerUserId === actor.userId ? "mgr" : null;
  if (level === "hr") return actor.isHr ? "hr" : null;
  return null;
}

export type CorrectionDecideParse = { ok: true; value: { decision: "approved" | "rejected"; reason: string | null } } | { ok: false; message: string };

/** { decision: "approve" | "reject", reason } — từ chối thiếu lý do → lỗi. */
export function parseCorrectionDecision(body: unknown): CorrectionDecideParse {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: CORRECTION_MSG.bodyInvalid };
  const b = body as Record<string, unknown>;
  const decision = b.decision === "approve" ? "approved" : b.decision === "reject" ? "rejected" : null;
  if (!decision) return { ok: false, message: CORRECTION_MSG.decisionInvalid };
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (decision === "rejected") {
    if (!reason) return { ok: false, message: CORRECTION_MSG.rejectReasonRequired };
    if (reason.length > CORRECTION_REASON_MAX) return { ok: false, message: otMsg(CORRECTION_MSG.reasonTooLong, { max: CORRECTION_REASON_MAX }) };
  }
  return { ok: true, value: { decision, reason: decision === "rejected" ? reason : null } };
}

/** Ghi chú lịch sử lúc Nhân sự duyệt: giờ trước và sau khi cập nhật bảng chấm công (giờ gốc giữ lại). */
export function appliedNote(before: { in: Date | null; out: Date | null }, after: { in: Date; out: Date }): string {
  const fmt = (d: Date | null) => vnClockOf(d) ?? "—";
  return `Cập nhật giờ chấm công: ${fmt(before.in)}–${fmt(before.out)} → ${fmt(after.in)}–${fmt(after.out)}`;
}

// ---------- Dữ liệu API (snake_case) ----------

export interface EvidenceApi {
  id: string;
  file_name: string;
  file_size: number;
  mime_type: string;
  /** Link xem (máy chủ kiểm quyền rồi chuyển tới link ký ngắn hạn). */
  url: string;
}

export interface ApprovalEventApi {
  /** submitted | approved | rejected | returned */
  action: string;
  level: string | null;
  actor_name: string | null;
  note: string | null;
  at: string;
}

export interface CorrectionApi {
  id: string;
  work_date: string;
  user_name: string | null;
  /** "HH:MM" giờ VN. */
  proposed_check_in: string;
  proposed_check_out: string;
  original_check_in: string | null;
  original_check_out: string | null;
  reason: string;
  status: CorrectionStatus;
  reject_reason: string | null;
  created_at: string;
  evidence: EvidenceApi[];
  history: ApprovalEventApi[];
}

export const evidenceUrlOf = (id: string) => `/api/v1/attendance/evidence/${id}`;

export function toEvidenceApi(e: { id: string; fileName: string; fileSize: number; mimeType: string }): EvidenceApi {
  return { id: e.id, file_name: e.fileName, file_size: e.fileSize, mime_type: e.mimeType, url: evidenceUrlOf(e.id) };
}

// ---------- File bằng chứng ----------

/** Đuôi file → Content-Type được nhận (ảnh jpg / png, PDF). Máy chủ kiểm thêm nội dung file (magic bytes) khi tải lên. */
export const EVIDENCE_TYPES: Readonly<Record<string, string>> = Object.freeze({
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  pdf: "application/pdf",
});

/** Thuộc tính accept của ô chọn file. */
export const EVIDENCE_ACCEPT = ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf";

/** Tên file có đuôi được nhận không (kiểm sớm ở màn hình — máy chủ vẫn kiểm lại). */
export function isEvidenceFileName(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot > 0 && Object.hasOwn(EVIDENCE_TYPES, name.slice(dot + 1).toLowerCase());
}

/** Thư mục R2 + dạng key của file bằng chứng: attendance-evidence/<userId>/<ms>-<32 hex>-<tên an toàn>. */
export const EVIDENCE_FOLDER = "attendance-evidence";
const EVIDENCE_TAIL_RE = /^\d{13}-[0-9a-f]{32}-[A-Za-z0-9._-]{1,120}$/;

/** Key là file bằng chứng do chính `userId` tải lên (đúng dạng máy chủ sinh). */
export function isEvidenceKeyOf(userId: string, key: string): boolean {
  const prefix = `${EVIDENCE_FOLDER}/${userId}/`;
  return key.startsWith(prefix) && EVIDENCE_TAIL_RE.test(key.slice(prefix.length));
}
