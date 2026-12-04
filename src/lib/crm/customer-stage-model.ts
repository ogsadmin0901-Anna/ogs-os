// Stage khách hàng (outreach) — EXC-1953, EXC-2218. THUẦN (dùng cả server, client, test): bộ stage mặc định, khách chưa có
// stage → stage đầu, tên stage trùng, sắp lại thứ tự, tự điền ngày khi đổi stage. OGS-16: đã bỏ Kanban khách hàng (lọc /
// đếm / thẻ / panel) — stage đổi ở cột Stage của Sheet.
// Test: customer-stage-model.test.ts.

import { vnYmd } from "@/lib/calendar-time";

/** Space chưa có stage nào → tạo bộ này (spec mục 6), theo đúng thứ tự. */
export const DEFAULT_CUSTOMER_STAGES = ["Chưa tiếp cận", "Đã liên hệ", "Quan tâm", "Đang có deal", "Đã mua", "Chăm sóc", "Ngừng"] as const;

export const CUSTOMER_STAGE_FIELD = "customerStage";
export const CUSTOMER_STAGE_EDIT_DENIED = "Bạn chưa được quyền sửa khách này — nhờ Quản lý space đổi giúp";
export const KEEP_ONE_STAGE = "Cần giữ ít nhất 1 stage.";

export interface StageRef {
  id: string;
  name: string;
}

/** Stage của khách: stage còn tồn tại → stage đó; chưa có stage / stage lạ → stage đầu tiên (spec mục 6, mục 9). */
export function effectiveStageId(stageId: string | null | undefined, stages: readonly StageRef[]): string | null {
  if (stages.length === 0) return null;
  if (stageId && stages.some((s) => s.id === stageId)) return stageId;
  return stages[0].id;
}

/** Bỏ dấu + chữ thường — so chữ nhập tay ("Hà Nội" = "ha noi"). */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Tên stage trùng trong space (không phân biệt hoa thường / dấu cách thừa); `exceptId` = stage đang sửa. */
export function isDuplicateStageName(name: string, stages: readonly StageRef[], exceptId?: string): boolean {
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  return stages.some((s) => s.id !== exceptId && s.name.trim().toLowerCase().replace(/\s+/g, " ") === key);
}

/** Sắp lại danh sách: đưa phần tử ở `from` tới vị trí `to` (kéo tay nắm trong Settings). Chỉ số sai → giữ nguyên. */
export function reorderIds(ids: readonly string[], from: number, to: number): string[] {
  const out = [...ids];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** Stage khách về khi xoá `deletedId`: stage đầu tiên trong số stage còn lại; null = không còn stage nào (không được xoá). */
export function fallbackStageAfterDelete<T extends StageRef>(stages: readonly T[], deletedId: string): T | null {
  return stages.find((s) => s.id !== deletedId) ?? null;
}

// ========== Tự điền ngày khi đổi khách sang stage (EXC-2218) ==========

/** Lựa chọn "Không điền" của ô "Tự điền ngày vào trường" (Settings > Stage khách hàng). */
export const STAGE_DATE_FIELD_NONE = "";
export const STAGE_DATE_FIELD_INVALID = "Trường đã chọn không còn là trường Ngày của khách hàng — tải lại trang";

/** Định nghĩa trường tuỳ chỉnh tối thiểu để xét có dùng làm "trường Ngày của khách" được không. */
export interface StageDateFieldDef {
  id: string;
  spaceId: string;
  entity: string;
  type: string;
}

/** Trường dùng được cho stage: cùng space, trường của khách hàng, dạng Ngày. */
export function isStageDateField(field: StageDateFieldDef | null | undefined, spaceId: string): field is StageDateFieldDef {
  return !!field && field.spaceId === spaceId && field.entity === "customer" && field.type === "DATE";
}

/** Tiêu đề nhóm trường tuỳ chỉnh trong ô chọn "Tự điền ngày" (arena còn nhóm mốc ngày cố định CRM / ARX / Ranking — đã bỏ). */
export const STAGE_DATE_GROUP_CUSTOM = "Trường tuỳ chỉnh";

/** Lựa chọn của ô "Tự điền ngày vào trường": Không điền → trường tuỳ chỉnh dạng Ngày của khách. */
export function stageDateFieldOptions(customFields: readonly { id: string; name: string }[]): { value: string; label: string; group?: string }[] {
  return [
    { value: STAGE_DATE_FIELD_NONE, label: "Không điền" },
    ...customFields.map((f) => ({ value: f.id, label: f.name, group: STAGE_DATE_GROUP_CUSTOM })),
  ];
}

/**
 * EXC-2251: câu gợi ý "Tạo trường dạng Ngày…" chỉ hiện khi ô chọn không có lựa chọn nào ngoài "Không điền"
 * (space chưa có trường Ngày tuỳ chỉnh nào của khách).
 */
export function showStageDateFieldHint(options: readonly { value: string }[]): boolean {
  return !options.some((o) => o.value !== STAGE_DATE_FIELD_NONE);
}

/**
 * id trường đang gắn của stage để hiện trên ô chọn: trường đã xoá / đổi kiểu → "Không điền" (spec mục 9).
 */
export function effectiveStageDateFieldId(dateFieldId: string | null | undefined, validFieldIds: readonly string[]): string {
  if (!dateFieldId) return STAGE_DATE_FIELD_NONE;
  return validFieldIds.includes(dateFieldId) ? dateFieldId : STAGE_DATE_FIELD_NONE;
}

/**
 * Ngày cần ghi vào trường Ngày của stage đích khi khách được đổi sang ("YYYY-MM-DD", giờ VN — cùng định dạng ô Ngày sửa tay);
 * null = không ghi gì. Chỉ điền khi stage có gắn trường hợp lệ và trường đang trống — đã có ngày (đổi trước / nhập tay) thì giữ
 * nguyên (spec G2). Chỉ xét stage đích, không điền stage ở giữa khi đổi nhảy cóc (spec mục 2).
 */
export function stageAutoFillDate(
  field: StageDateFieldDef | null | undefined,
  spaceId: string,
  currentValue: string | null | undefined,
  now: Date,
): string | null {
  if (!isStageDateField(field, spaceId)) return null;
  if (currentValue && currentValue.trim()) return null;
  return vnYmd(now);
}
