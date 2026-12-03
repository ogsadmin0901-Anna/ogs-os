import { z } from "zod";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { DECLINE_NOTE_MIN, INTAKE_BULK_MAX, INTAKE_NOTE_MAX, type IntakeDecision } from "@/lib/intake";
import { PROPOSAL_DESCRIPTION_MAX } from "@/lib/intake-brief";

// Whitelist input của src/actions/work-item-intake.ts (Discovery). Module thuần, dùng được ở client (validate form trước
// khi gọi action). Parse ở server bằng parseInput (@/lib/validations/goal) → ActionError("Dữ liệu không hợp lệ: …").
// Mọi schema là strictObject (key lạ → lỗi); không có object lồng nhau.

/** Như ID_MAX_LENGTH của @/lib/ids (module đó server-only; file này không). */
const ID_MAX_LENGTH = 40;
const QUERY_MAX = 200;

const requiredId = z.string().min(1).max(ID_MAX_LENGTH);
/** FK tuỳ chọn: undefined / null / "" → null (không gắn). Kiểm cùng space làm ở action. */
const optionalFk = z
  .union([z.string().max(ID_MAX_LENGTH), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

const title = z
  .string()
  .trim()
  .min(1, "Tên User Story không được để trống")
  .max(WORK_ITEM_TITLE_MAX, `Tên tối đa ${WORK_ITEM_TITLE_MAX} ký tự`);

/** Mô tả (chữ thuần, nhiều dòng): trống / chỉ khoảng trắng → null. Server tự dựng HTML (proposalDescriptionHtml). */
const description = z
  .string()
  .max(PROPOSAL_DESCRIPTION_MAX, `Mô tả tối đa ${PROPOSAL_DESCRIPTION_MAX} ký tự`)
  .nullish()
  .transform((v) => (v && v.trim() ? v : null));

/**
 * proposeWorkItem: tạo US ở Discovery. Reporter luôn là người gọi; status luôn TODO; ưu tiên mặc định của cột (MEDIUM);
 * không nhận sprint / version. Hộp đề xuất chỉ có Tên + Mô tả; loại = Story (client chọn sẵn), Epic / Sản phẩm = theo
 * bộ lọc đang bật của tab (tuỳ chọn).
 */
export const proposeWorkItemSchema = z.strictObject({
  spaceId: requiredId,
  title,
  typeId: requiredId,
  /** Epic cha (cùng space). Epic có sản phẩm → sản phẩm của US lấy theo Epic (bỏ qua productId). */
  parentId: optionalFk,
  productId: optionalFk,
  description,
  /**
   * Dự án (cùng space) mục chấm điểm cho — ô "Dự án" của Discovery (discoveryProjectId). Tuỳ chọn; phiên trao đổi với Claude về 1 dự án
   * gắn sẵn (src/lib/discussion/add.ts). Dự án có sản phẩm → sản phẩm của US theo dự án khi không có Epic.
   */
  discoveryProjectId: optionalFk,
});
export type ProposeWorkItemInput = z.input<typeof proposeWorkItemSchema>;

const ids = z
  .array(requiredId)
  .min(1, "Chưa chọn mục nào")
  .max(INTAKE_BULK_MAX, `Tối đa ${INTAKE_BULK_MAX} mục mỗi lần`);

const optionalNote = z
  .string()
  .trim()
  .max(INTAKE_NOTE_MAX, `Ghi chú tối đa ${INTAKE_NOTE_MAX} ký tự`)
  .nullish()
  .transform((v) => (v ? v : null));

/** Quyết định chỉ cần danh sách item (+ ghi chú tuỳ chọn). */
const decision = <D extends Exclude<IntakeDecision, "DECLINE">>(name: D) =>
  z.strictObject({ decision: z.literal(name), ids, note: optionalNote });

/**
 * decideIntake. ACCEPT / PLAN_NEXT / PLAN_LATER: ghi chú tuỳ chọn. DECLINE: lý do BẮT BUỘC (3–500 ký tự).
 * UNPLAN / REOPEN / SEND_BACK: `note` được nhận nhưng bỏ qua (các quyết định này xoá ghi chú; lý do cũ còn trong History).
 */
export const intakeDecisionSchema = z.discriminatedUnion("decision", [
  // Làm ngay: `projectId` = dự án người chọn trong hộp quyết cho các mục CHƯA gắn dự án (mục đã có dự án giữ nguyên).
  z.strictObject({ decision: z.literal("ACCEPT"), ids, note: optionalNote, projectId: optionalFk }),
  decision("PLAN_NEXT"),
  decision("PLAN_LATER"),
  decision("UNPLAN"),
  z.strictObject({
    decision: z.literal("DECLINE"),
    ids,
    note: z
      .string({ error: "Cần nhập lý do Không làm" })
      .trim()
      .min(DECLINE_NOTE_MIN, `Lý do Không làm tối thiểu ${DECLINE_NOTE_MIN} ký tự`)
      .max(INTAKE_NOTE_MAX, `Lý do tối đa ${INTAKE_NOTE_MAX} ký tự`),
  }),
  decision("REOPEN"),
  decision("SEND_BACK"),
]);
export type IntakeDecisionInput = z.input<typeof intakeDecisionSchema>;
export type IntakeDecisionParsed = z.output<typeof intakeDecisionSchema>;

/** Giá trị đặc biệt của bộ lọc epic / người phụ trách: chưa gắn. */
export const DISCOVERY_FILTER_NONE = "none";

/**
 * Bộ lọc phía server (tuỳ chọn) của getDiscoveryItems. Tab Discovery thường lọc ở client bằng matchesBacklogFilters;
 * bộ lọc này dành cho link sâu (vd epic panel "+N đề xuất" → ?epic=<id>) và cho danh sách lớn.
 */
export const discoveryFiltersSchema = z
  .strictObject({
    query: z.string().trim().max(QUERY_MAX),
    /** epicId | "none" (chưa gắn Epic). */
    epicId: requiredId,
    typeId: requiredId,
    /** userId | "none" (chưa giao). */
    assigneeId: requiredId,
  })
  .partial();
export type DiscoveryFiltersInput = z.input<typeof discoveryFiltersSchema>;
