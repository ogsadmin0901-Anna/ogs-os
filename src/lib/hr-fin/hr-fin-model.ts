import type { Prisma } from "@prisma/client";

// Mẫu space "HR & FIN" (OGS-148) — luật THUẦN (không import db), dùng chung server + client. Test: hr-fin-model.test.ts.
// Space HR_FIN: việc vận hành Nhân sự / Tài chính, luôn Riêng tư (chỉ Admin hệ thống + thành viên), agent / MCP không bao giờ đọc,
// workflow 6 trạng thái dùng enum có sẵn (chỉ đổi tên hiển thị) + luật duyệt (vào Hoàn thành chỉ từ Chờ duyệt, chỉ người duyệt).
// Dữ liệu gốc (hồ sơ, lương, sổ sách) vẫn ở module Nhân sự / Báo cáo & Tài chính — việc chỉ chứa link + id nhân viên.

export const HR_FIN_SPACE_TYPE = "HR_FIN";

export function isHrFinSpaceType(type: string | null | undefined): boolean {
  return type === HR_FIN_SPACE_TYPE;
}

// ---------- Loại việc + mẫu định kỳ nạp sẵn (spec mục 6) ----------

export type HrFinWorkTypeKey = "hr" | "fin" | "recurring" | "approval";

/** 4 loại việc nạp sẵn khi tạo space. Tên là dữ liệu (quản trị space đổi được ở Cài đặt → Loại việc). */
// i18n-ignore — dữ liệu nạp sẵn
export const HR_FIN_WORK_TYPES: readonly { key: HrFinWorkTypeKey; name: string; icon: string; color: string }[] = [
  { key: "hr", name: "Việc HR", icon: "👥", color: "#0ea5e9" },
  { key: "fin", name: "Việc FIN", icon: "💵", color: "#22c55e" },
  { key: "recurring", name: "Việc định kỳ", icon: "🔁", color: "#8b5cf6" },
  { key: "approval", name: "Hồ sơ/Phê duyệt", icon: "📝", color: "#f59e0b" },
];

export const HR_FIN_GROUPS = ["HR", "FIN"] as const;
export type HrFinGroupValue = (typeof HR_FIN_GROUPS)[number];
export const HR_FIN_PERIOD_TYPES = ["MONTH", "QUARTER", "YEAR"] as const;
export type HrFinPeriodTypeValue = (typeof HR_FIN_PERIOD_TYPES)[number];
export const HR_FIN_CYCLES = ["MONTH", "QUARTER", "YEAR", "ON_DEMAND"] as const;
export type HrFinCycleValue = (typeof HR_FIN_CYCLES)[number];

export const isHrFinGroup = (v: unknown): v is HrFinGroupValue => typeof v === "string" && (HR_FIN_GROUPS as readonly string[]).includes(v);
export const isHrFinPeriodType = (v: unknown): v is HrFinPeriodTypeValue =>
  typeof v === "string" && (HR_FIN_PERIOD_TYPES as readonly string[]).includes(v);
export const isHrFinCycle = (v: unknown): v is HrFinCycleValue => typeof v === "string" && (HR_FIN_CYCLES as readonly string[]).includes(v);

/**
 * Quy tắc hạn của mẫu: hạn = ngày `dueDay` (null = ngày cuối tháng) của tháng (tháng cuối của kỳ + `dueMonthOffset`).
 *  - Tháng: offset 0 = tháng này, 1 = tháng sau.
 *  - Quý: offset 1 = tháng đầu quý sau (ngày N hoặc cuối tháng).
 *  - Năm: offset 1–12 = tháng của năm sau (vd 3 + ngày 31 = 31/3 năm sau).
 *  - Khi cần: không có hạn (cả 2 null).
 */
export interface HrFinDueRule {
  cycle: HrFinCycleValue;
  dueMonthOffset: number | null;
  dueDay: number | null;
}

export interface HrFinTemplateSeed extends HrFinDueRule {
  name: string;
  group: HrFinGroupValue;
  typeKey: HrFinWorkTypeKey;
}

const monthly = (name: string, group: HrFinGroupValue, dueMonthOffset: number, dueDay: number | null): HrFinTemplateSeed => ({
  name,
  group,
  typeKey: "recurring",
  cycle: "MONTH",
  dueMonthOffset,
  dueDay,
});
const onDemand = (name: string, typeKey: HrFinWorkTypeKey): HrFinTemplateSeed => ({
  name,
  group: "HR",
  typeKey,
  cycle: "ON_DEMAND",
  dueMonthOffset: null,
  dueDay: null,
});

/** Mẫu việc định kỳ nạp sẵn (spec mục 6) — hạn theo lệ thường, sửa được ở Cài đặt; không phải tư vấn thuế. */
// i18n-ignore — dữ liệu nạp sẵn
export const HR_FIN_DEFAULT_TEMPLATES: readonly HrFinTemplateSeed[] = [
  monthly("Chấm công & chốt công", "HR", 0, null),
  monthly("Chạy lương", "HR", 1, 5),
  monthly("Nộp BHXH", "HR", 1, 20),
  monthly("Rà hợp đồng sắp hết hạn", "HR", 0, 25),
  onDemand("Onboarding", "hr"),
  onDemand("Offboarding", "hr"),
  onDemand("Offer letter", "approval"),
  monthly("Đối soát ngân hàng", "FIN", 1, 5),
  monthly("Công nợ phải thu", "FIN", 1, 10),
  monthly("Công nợ phải trả", "FIN", 1, 10),
  monthly("Xuất hóa đơn", "FIN", 0, null),
  { name: "Thuế GTGT", group: "FIN", typeKey: "recurring", cycle: "QUARTER", dueMonthOffset: 1, dueDay: null },
  monthly("Thuế TNCN", "FIN", 1, 20),
  { name: "Thuế TNDN", group: "FIN", typeKey: "recurring", cycle: "YEAR", dueMonthOffset: 3, dueDay: 31 },
  monthly("Báo cáo P&L tháng", "FIN", 1, 10),
  monthly("Cashflow", "FIN", 1, 10),
];

export const HR_FIN_TEMPLATE_NAME_MAX = 200;

export const HR_FIN_MSG = {
  invalidDueRule: "Quy tắc hạn không hợp lệ",
  templateNameRequired: "Nhập tên mẫu",
  templateNameTooLong: `Tên mẫu tối đa ${HR_FIN_TEMPLATE_NAME_MAX} ký tự`,
  invalidDocUrl: "Link tài liệu phải bắt đầu bằng http:// hoặc https://",
  invalidPeriodKey: "Kỳ không đúng dạng (tháng 2026-12, quý 2026-Q4, năm 2026)",
  periodKeyNeedsType: "Chọn loại kỳ (Tháng / Quý / Năm) trước khi nhập kỳ",
  fieldsOnlyHrFin: "Kỳ, Nhóm, Link tài liệu, Nhân viên liên quan chỉ dùng ở space HR & FIN",
  onlyFromReview: "Chỉ chuyển sang “Hoàn thành” từ “Chờ duyệt”",
  selfApprove: "Người làm không tự duyệt việc của mình",
  notApprover: "Chỉ người duyệt của việc (để trống thì chủ space) hoặc Admin mới chuyển sang “Hoàn thành”",
  agentNotAllowed: "Không giao việc HR & FIN cho agent AI (người làm / người duyệt phải là người thật)",
  ownerOnly: "Chỉ chủ space hoặc Admin mới sửa được mẫu việc định kỳ",
  templateNotFound: "Mẫu việc định kỳ không tồn tại",
  employeeNotFound: "Nhân viên không tồn tại",
  notHrFinSpace: "Space này không phải space HR & FIN",
  typeChangeLocked: "Không đổi được loại space sang / khỏi HR & FIN",
  approveSeparately: "Duyệt là bước riêng — không đổi người làm / người duyệt cùng lúc với chuyển sang “Hoàn thành”",
  reviewerLocked: "Việc đang chờ duyệt — chỉ chủ space hoặc Admin đổi được người duyệt",
  notInReview: "Việc không còn ở “Chờ duyệt” — tải lại trang",
  notDecider: "Chỉ người duyệt của việc (để trống thì chủ space) hoặc Admin mới duyệt / trả lại việc này",
} as const;

/** Quy tắc hạn hợp lệ theo chu kỳ (giống CHECK ở prisma/sql/2026-12-11-ogs148-hr-fin.sql, chặt hơn theo từng chu kỳ). */
export function isValidDueRule(rule: HrFinDueRule): boolean {
  const { cycle, dueMonthOffset: offset, dueDay: day } = rule;
  if (cycle === "ON_DEMAND") return offset === null && day === null;
  if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) return false;
  if (offset === null || !Number.isInteger(offset)) return false;
  if (cycle === "MONTH") return offset === 0 || offset === 1;
  if (cycle === "QUARTER") return offset === 1;
  return offset >= 1 && offset <= 12;
}

// ---------- Kỳ (periodKey) ----------

const PERIOD_KEY_RE: Record<HrFinPeriodTypeValue, RegExp> = {
  MONTH: /^\d{4}-(0[1-9]|1[0-2])$/,
  QUARTER: /^\d{4}-Q[1-4]$/,
  YEAR: /^\d{4}$/,
};

export function isValidPeriodKey(type: HrFinPeriodTypeValue, key: string): boolean {
  return PERIOD_KEY_RE[type].test(key);
}

/** Kỳ chứa ngày `ymd` ("YYYY-MM-DD"). */
export function periodKeyOf(type: HrFinPeriodTypeValue, ymd: string): string {
  const year = ymd.slice(0, 4);
  const month = Number(ymd.slice(5, 7));
  if (type === "YEAR") return year;
  if (type === "QUARTER") return `${year}-Q${Math.ceil(month / 3)}`;
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Tháng cuối (năm, tháng 1–12) của kỳ; key sai dạng → null. */
function lastMonthOf(type: HrFinPeriodTypeValue, key: string): { year: number; month: number } | null {
  if (!isValidPeriodKey(type, key)) return null;
  const year = Number(key.slice(0, 4));
  if (type === "YEAR") return { year, month: 12 };
  if (type === "QUARTER") return { year, month: Number(key.slice(6)) * 3 };
  return { year, month: Number(key.slice(5, 7)) };
}

/** Kỳ dạng hiển thị (giống nhau mọi ngôn ngữ): "12/2026", "Q4/2026", "2026". Key lạ → giữ nguyên. */
export function formatPeriodKey(key: string | null | undefined): string {
  if (!key) return "";
  const month = /^(\d{4})-(\d{2})$/.exec(key);
  if (month) return `${month[2]}/${month[1]}`;
  const quarter = /^(\d{4})-(Q[1-4])$/.exec(key);
  if (quarter) return `${quarter[2]}/${quarter[1]}`;
  return key;
}

/** Lựa chọn kỳ cho ô chọn Quý / Năm quanh năm của `todayYmd` (năm trước → năm sau; Năm: ±2). Tháng dùng ô chọn tháng. */
export function periodKeyChoices(type: "QUARTER" | "YEAR", todayYmd: string): string[] {
  const year = Number(todayYmd.slice(0, 4));
  if (type === "YEAR") return [year - 2, year - 1, year, year + 1, year + 2].map(String);
  return [year - 1, year, year + 1].flatMap((y) => [1, 2, 3, 4].map((q) => `${y}-Q${q}`));
}

/** Kỳ của việc so sánh được để xếp (key cùng dạng "YYYY…" → xếp chữ là đúng thứ tự thời gian trong cùng loại). */
export function comparePeriodKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Hạn ("YYYY-MM-DD") của mẫu cho kỳ `periodKey` (cùng loại với chu kỳ); "Khi cần" / quy tắc sai / kỳ sai → null. */
export function dueDateOf(rule: HrFinDueRule, periodKey: string): string | null {
  if (rule.cycle === "ON_DEMAND" || !isValidDueRule(rule)) return null;
  const last = lastMonthOf(rule.cycle, periodKey);
  if (!last || rule.dueMonthOffset === null) return null;
  const index = last.year * 12 + (last.month - 1) + rule.dueMonthOffset;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const day = Math.min(rule.dueDay ?? 31, daysInMonth(year, month));
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// ---------- Trường của việc ----------

export const HR_FIN_DOC_URL_MAX = 2000;

/** Link tài liệu: http:// hoặc https://, không khoảng trắng, URL đọc được. */
export function isHttpUrl(value: string): boolean {
  if (value.length > HR_FIN_DOC_URL_MAX || !/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Chuỗi trông giống số tài khoản (9–16 chữ số liền, cho phép cách / gạch giữa các nhóm) hoặc CCCD (12 số) trong mô tả — chỉ để
 * CẢNH BÁO (vẫn cho lưu). `text` có thể là HTML của trình soạn thảo: thẻ HTML = ngắt dòng (không nối số của 2 đoạn).
 */
export function hasSensitiveNumber(text: string | null | undefined): boolean {
  if (!text) return false;
  const plain = text
    .replace(/<[^>]*>/g, "\n")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/\u00a0/g, " ");
  return /(?<!\d)\d(?:[ -]?\d){8,15}(?![ -]?\d)/.test(plain);
}

// ---------- Luật duyệt (spec mục 5) ----------

export interface HrFinApprovalInput {
  fromStatus: string | null;
  toStatus: string;
  statusChanged: boolean;
  actorId: string;
  actorIsAdmin: boolean;
  /** Người làm đang có trong DB (TRƯỚC khi lưu — bản sửa đổi người làm không tính). */
  assigneeId: string | null | undefined;
  /** Người duyệt đang có trong DB (TRƯỚC khi lưu). */
  reviewerId: string | null | undefined;
  /** Người duyệt còn là thành viên space (bị xoá khỏi space → quyền duyệt về chủ space). */
  reviewerIsMember: boolean;
  /** Chủ space (Owner). */
  ownerIds: readonly string[];
}

/** Người được duyệt: Người duyệt của việc (còn trong space); trống / đã rời space → chủ space. */
export function effectiveApproverIds(reviewerId: string | null | undefined, reviewerIsMember: boolean, ownerIds: readonly string[]): string[] {
  return reviewerId && reviewerIsMember ? [reviewerId] : [...ownerIds];
}

/** Người này bấm Duyệt được không (Admin luôn được, người làm không tự duyệt). */
export function canApproveHrFin(input: Omit<HrFinApprovalInput, "fromStatus" | "toStatus" | "statusChanged">): boolean {
  if (input.actorIsAdmin) return true;
  if (input.assigneeId && input.assigneeId === input.actorId) return false;
  return effectiveApproverIds(input.reviewerId, input.reviewerIsMember, input.ownerIds).includes(input.actorId);
}

/** Lỗi luật duyệt (tiếng Việt) hoặc null. Chỉ xét lần CHUYỂN sang Hoàn thành (DONE). */
export function hrFinApprovalError(input: HrFinApprovalInput): string | null {
  if (!input.statusChanged || input.toStatus !== "DONE") return null;
  if (input.fromStatus !== "IN_REVIEW") return HR_FIN_MSG.onlyFromReview;
  if (input.actorIsAdmin) return null;
  if (input.assigneeId && input.assigneeId === input.actorId) return HR_FIN_MSG.selfApprove;
  return canApproveHrFin(input) ? null : HR_FIN_MSG.notApprover;
}

export type HrFinDecision = "approve" | "return";

/** Trạng thái đích của nút ở tab Phê duyệt: Duyệt → Hoàn thành, Trả lại → Đang làm. */
export function hrFinDecisionStatus(decision: HrFinDecision): "DONE" | "IN_PROGRESS" {
  return decision === "approve" ? "DONE" : "IN_PROGRESS";
}

/**
 * Lỗi khi bấm Duyệt / Trả lại ở tab Phê duyệt (cùng luật với nút hiện ở màn — canApproveHrFin) hoặc null. Không đòi quyền sửa việc
 * của space: người duyệt chỉ cần xem được việc. Người làm / người duyệt là giá trị đang có trong DB.
 */
export function hrFinDecisionError(input: Omit<HrFinApprovalInput, "toStatus" | "statusChanged">): string | null {
  if (input.fromStatus !== "IN_REVIEW") return HR_FIN_MSG.notInReview;
  if (input.actorIsAdmin) return null;
  if (input.assigneeId && input.assigneeId === input.actorId) return HR_FIN_MSG.selfApprove;
  return canApproveHrFin(input) ? null : HR_FIN_MSG.notDecider;
}

export interface HrFinPeopleChangeInput {
  /** Trạng thái đang có (trước khi lưu). */
  currentStatus: string;
  /** Bản sửa chuyển sang Hoàn thành. */
  toDone: boolean;
  /** Bản sửa đổi người làm / người duyệt (khác giá trị đang có). */
  assigneeChanged: boolean;
  reviewerChanged: boolean;
  actorIsAdmin: boolean;
  actorIsOwner: boolean;
}

/**
 * Luật đổi người ở việc HR & FIN (bản sửa của form / API): không đổi người làm / người duyệt cùng lúc với chuyển sang Hoàn thành
 * (chặn tự đặt mình làm người duyệt rồi duyệt luôn); việc đang Chờ duyệt thì chỉ chủ space / Admin đổi người duyệt. Admin: luôn được.
 */
export function hrFinPeopleChangeError(input: HrFinPeopleChangeInput): string | null {
  if (input.actorIsAdmin || (!input.assigneeChanged && !input.reviewerChanged)) return null;
  if (input.toDone) return HR_FIN_MSG.approveSeparately;
  if (input.reviewerChanged && input.currentStatus === "IN_REVIEW" && !input.actorIsOwner) return HR_FIN_MSG.reviewerLocked;
  return null;
}

// ---------- Ai thấy việc / space HR_FIN (spec mục 8) ----------

export interface HrFinViewer {
  userId: string;
  /** Admin hệ thống (enum ADMIN). */
  isAdmin: boolean;
  /** Đang chạy qua API agent / MCP / bot làm thay người — luôn không thấy HR_FIN, kể cả bot toàn quyền. */
  isAi: boolean;
}

const NOT_HR_FIN_ITEM: Prisma.WorkItemWhereInput[] = [{ spaceId: null }, { space: { type: { not: "HR_FIN" } } }];

/**
 * Điều kiện Prisma: việc người xem được thấy xét riêng luật HR_FIN — việc không thuộc space HR_FIN, hoặc người xem là thành viên space
 * đó (Admin: mọi việc). Agent / MCP: không bao giờ thấy việc HR_FIN. Quyền "Xem tất cả việc" / "Toàn công ty" KHÔNG mở được HR_FIN.
 * Gộp bằng AND với điều kiện khác; {} = không giới hạn.
 */
export function hrFinVisibilityWhere(viewer: HrFinViewer): Prisma.WorkItemWhereInput {
  if (viewer.isAi) return { OR: [...NOT_HR_FIN_ITEM] };
  if (viewer.isAdmin) return {};
  return { OR: [...NOT_HR_FIN_ITEM, { space: { members: { some: { userId: viewer.userId } } } }] };
}

/** Như hrFinVisibilityWhere cho bảng space (menu space, danh sách space, lựa chọn bộ lọc). */
export function hrFinSpaceVisibilityWhere(viewer: HrFinViewer): Prisma.SpaceWhereInput {
  if (viewer.isAi) return { type: { not: "HR_FIN" } };
  if (viewer.isAdmin) return {};
  return { OR: [{ type: { not: "HR_FIN" } }, { members: { some: { userId: viewer.userId } } }] };
}

/** Loại trừ mọi việc HR_FIN (dữ liệu dựng cho bộ nhớ agent / tình hình dự án — không theo người xem). */
export const HR_FIN_EXCLUDED_WHERE: Prisma.WorkItemWhereInput = { OR: [...NOT_HR_FIN_ITEM] };

// ---------- Hiển thị ----------

/** Namespace tên trạng thái: space HR_FIN đổi tên hiển thị (Hoàn thành, Tạm hoãn) — enum giữ nguyên. */
export function workStatusNamespace(spaceType: string | null | undefined): "common.workStatusHrFin" | "common.workStatus" {
  return isHrFinSpaceType(spaceType) ? "common.workStatusHrFin" : "common.workStatus";
}
