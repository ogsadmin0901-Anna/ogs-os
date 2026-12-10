// Booking creator KOL / affiliate / UGC (OGS-82 spec 04.6, mục 5–8). THUẦN — dùng chung server action + giao diện; test cạnh file.
// Thẻ đi qua 6 cột kanban, chuyển tới / lùi / nhảy cột đều được (mỗi lần chuyển = 1 dòng lịch sử).
// Phí / hoa hồng chỉ người có finance.view HOẶC người phụ trách dự án của thẻ (SpaceProject.ownerId) được thấy — server bỏ số trước khi trả.

import { z } from "zod";
import { MAX_MONEY, idField, intMin, optIdField, optUrl, optYmd, parseWith, reqText, text, type ParseResult } from "@/lib/commerce/booking-form";

export const CREATOR_STATUSES = ["BRIEF", "SHORTLIST", "SAMPLE", "APPROVED", "POSTED", "REPORTED"] as const;
export type CreatorStatus = (typeof CREATOR_STATUSES)[number];

/** Trạng thái tính vào "Chi phí đã duyệt". */
export const CREATOR_APPROVED_COST_STATUSES: readonly CreatorStatus[] = ["APPROVED", "POSTED", "REPORTED"];
/** Trạng thái cần có link bài — thiếu thì gắn cờ. */
export const CREATOR_POST_REQUIRED_STATUSES: readonly CreatorStatus[] = ["POSTED", "REPORTED"];

export function isCreatorStatus(v: unknown): v is CreatorStatus {
  return typeof v === "string" && (CREATOR_STATUSES as readonly string[]).includes(v);
}

/** Chuyển thẻ: được tới / lùi / nhảy cột; chỉ từ chối khi trạng thái đích không hợp lệ hoặc không đổi gì. */
export function canMoveCreator(from: CreatorStatus, to: unknown): to is CreatorStatus {
  return isCreatorStatus(to) && to !== from;
}

/** Thẻ đã Đăng / Báo cáo mà link bài trống → cờ đỏ "Thiếu link bài". */
export function creatorMissingPostUrl(card: { status: CreatorStatus; postUrl: string | null | undefined }): boolean {
  return CREATOR_POST_REQUIRED_STATUSES.includes(card.status) && !(card.postUrl ?? "").trim();
}

/** Ai được xem phí / hoa hồng của thẻ: finance.view HOẶC phụ trách dự án của thẻ. Đổi định nghĩa "PIC dự án" thì chỉ sửa hàm này. */
export function canSeeCreatorFee(viewer: { userId: string; financeView: boolean }, projectOwnerId: string | null | undefined): boolean {
  if (viewer.financeView) return true;
  return !!projectOwnerId && projectOwnerId === viewer.userId;
}

export type CreatorFeeFields = { feeVnd: number | null; commissionPct: number | null };

/** Bỏ phí / hoa hồng khỏi dữ liệu trả về khi người xem không có quyền. `feeVisible` cho giao diện biết "—" là do quyền, không phải trống. */
export function redactCreatorFee<T extends CreatorFeeFields>(card: T, visible: boolean): T & { feeVisible: boolean } {
  if (visible) return { ...card, feeVisible: true };
  return { ...card, feeVnd: null, commissionPct: null, feeVisible: false };
}

/**
 * Trường phí khi lưu: người sửa không được xem phí → GIỮ giá trị cũ (bỏ qua giá trị gửi lên, không xoá).
 * Tạo mới (không có giá trị cũ) mà không có quyền → để trống.
 */
export function mergeCreatorFeeOnSave(
  input: CreatorFeeFields,
  previous: CreatorFeeFields | null,
  canSeeFee: boolean,
): CreatorFeeFields {
  if (canSeeFee) return { feeVnd: input.feeVnd, commissionPct: input.commissionPct };
  return previous ? { feeVnd: previous.feeVnd, commissionPct: previous.commissionPct } : { feeVnd: null, commissionPct: null };
}

export type CreatorCardFacts = {
  status: CreatorStatus;
  postUrl: string | null;
  feeVnd: number | null;
  /** false = người xem không được thấy phí thẻ này (đã bị bỏ ở server). */
  feeVisible: boolean;
};

export type CreatorSummary = {
  byStatus: Record<CreatorStatus, number>;
  total: number;
  missingPostUrl: number;
  /** null = người xem không thấy phí của thẻ nào (hiện "—"). */
  approvedCostVnd: number | null;
};

/** Số đếm trên hàng thẻ số — tính theo danh sách ĐÃ lọc. Chi phí đã duyệt chỉ cộng phí cố định (không cộng hoa hồng %). */
export function summarizeCreators(cards: readonly CreatorCardFacts[]): CreatorSummary {
  const byStatus = Object.fromEntries(CREATOR_STATUSES.map((s) => [s, 0])) as Record<CreatorStatus, number>;
  let missingPostUrl = 0;
  let anyFeeVisible = false;
  let approvedCostVnd = 0;
  for (const card of cards) {
    byStatus[card.status] += 1;
    if (creatorMissingPostUrl(card)) missingPostUrl += 1;
    if (!card.feeVisible) continue;
    anyFeeVisible = true;
    if (CREATOR_APPROVED_COST_STATUSES.includes(card.status) && card.feeVnd !== null && Number.isFinite(card.feeVnd)) {
      approvedCostVnd += card.feeVnd;
    }
  }
  return { byStatus, total: cards.length, missingPostUrl, approvedCostVnd: anyFeeVisible ? approvedCostVnd : null };
}

/** Thứ tự thẻ khi thả vào cột: đặt cuối cột đích. */
export function nextSortOrder(sortOrdersInTarget: readonly number[]): number {
  return sortOrdersInTarget.length ? Math.max(...sortOrdersInTarget) + 1 : 0;
}

// ---------- Form → dữ liệu lưu ----------

export const creatorInputSchema = z.strictObject({
  customerId: idField,
  projectId: idField,
  picUserId: optIdField,
  creatorName: reqText(200),
  contact: text(500),
  product: text(500),
  deliverables: text(),
  sampleQty: intMin(0),
  sampleSentAt: optYmd,
  sampleReceivedAt: optYmd,
  approvedAt: optYmd,
  feeVnd: z.number({ error: "err.number" }).int("err.int").min(0, "err.negative").max(MAX_MONEY, "err.tooLarge").nullable(),
  commissionPct: z
    .number({ error: "err.number" })
    .min(0, "err.pct")
    .max(100, "err.pct")
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "err.pctDecimals")
    .nullable(),
  usageRights: text(),
  postUrl: optUrl,
});

export type CreatorInput = z.infer<typeof creatorInputSchema>;

/** Kiểm cả form thẻ creator 1 lượt — trả lỗi THEO Ô (khoá "err.*"). Phí / hoa hồng kiểm ở đây, quyền xử lý ở mergeCreatorFeeOnSave. */
export function parseCreatorInput(input: unknown): ParseResult<CreatorInput> {
  return parseWith(creatorInputSchema, input);
}

/** Form trống khi tạo thẻ. */
export function emptyCreatorInput(): CreatorInput {
  return {
    customerId: "",
    projectId: "",
    picUserId: "",
    creatorName: "",
    contact: "",
    product: "",
    deliverables: "",
    sampleQty: 0,
    sampleSentAt: "",
    sampleReceivedAt: "",
    approvedAt: "",
    feeVnd: null,
    commissionPct: null,
    usageRights: "",
    postUrl: "",
  };
}
