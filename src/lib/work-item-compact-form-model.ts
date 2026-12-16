// OGS-132: "form gọn" cho Task của staff — luật THUẦN dùng chung mọi màn (panel / trang chi tiết, Tạo nhanh, form tạo ở Backlog),
// test: work-item-compact-form-model.test.ts. Chỉ ẨN trên giao diện — dữ liệu (Sprint, Points, Estimate…) giữ nguyên trong DB.
//
// Form gọn khi: space HR & FIN (OGS-148 — mọi loại việc), hoặc loại việc = Task VÀ (space KHÔNG phải OGS AI OS — OGS-152 — HOẶC
// space loại CRM — space Clients — HOẶC người làm là người thật). Ở space OGS: Task giao Agent / chưa giao → đầy đủ, giao người thật
// → gọn. Ngoài HR & FIN: Story / Bug / Epic / Deal / Subtask luôn đầy đủ.
// Mở lại nhóm ô ẩn trên màn đang mở (không lưu): Admin hệ thống — "Hiện trường nâng cao"; người sửa được việc — "Thêm trường" (OGS-152).

import { PROJECT_FIELD_KEY } from "@/lib/projects/work-item-targets-model";
import { spaceAllowsAgents } from "@/lib/people-options";

/** Loại space có form gọn cho mọi Task (Clients = space CRM — OGS-131). */
export const COMPACT_FORM_SPACE_TYPE = "CRM";

const TASK_TYPE = /^task$/i;

export interface CompactFormItem {
  /** Tên loại việc ("Task", "Story"…). */
  typeName: string | null | undefined;
}
export interface CompactFormSpace {
  /** Space.type ("SCRUM" / "CRM" / "DISCOVERY"…). */
  type: string | null | undefined;
  /**
   * Mã space (OGS-152): khác "OGS" (space OGS AI OS — AGENT_SPACE_KEY) → Task luôn gọn. Không truyền (undefined) = chưa biết mã → theo
   * luật cũ (CRM / người làm là người thật).
   */
  key?: string | null;
}
export interface CompactFormAssignee {
  isAgent: boolean;
}

/** Việc này hiện form gọn không. `assignee` null = chưa có người làm. */
export function isCompactWorkItem(
  item: CompactFormItem,
  space: CompactFormSpace | null | undefined,
  assignee: CompactFormAssignee | null | undefined,
): boolean {
  // OGS-148: space HR & FIN không có Sprint / Release / agent → mọi việc dùng form gọn.
  if (space?.type === "HR_FIN") return true;
  if (!item.typeName || !TASK_TYPE.test(item.typeName.trim())) return false;
  if (space?.type === COMPACT_FORM_SPACE_TYPE) return true;
  if (space?.key !== undefined && !spaceAllowsAgents(space.key)) return true;
  return !!assignee && !assignee.isAgent;
}

/**
 * Nút mở lại nhóm ô đã ẩn của form gọn (không lưu) — null = không hiện nút. Admin hệ thống giữ nút "Hiện trường nâng cao" như cũ;
 * người sửa được việc (không phải Admin) có nút "Thêm trường" (OGS-152). Form không gọn theo luật → không có nút.
 */
export type CompactToggleKind = "admin" | "addFields";
export function compactToggleKind(compactRule: boolean, viewer: { isSystemAdmin: boolean; canEdit: boolean }): CompactToggleKind | null {
  if (!compactRule) return null;
  if (viewer.isSystemAdmin) return "admin";
  return viewer.canEdit ? "addFields" : null;
}

/**
 * Người làm đang chọn (id) → { isAgent } cho isCompactWorkItem; "" / null = chưa giao. Tìm trong danh sách người (đã đánh dấu
 * isAgent); không có trong danh sách mà là người làm ban đầu → theo `initial`; còn lại coi là người thật.
 */
export function compactAssignee(
  assigneeId: string | null | undefined,
  people: readonly { id: string; isAgent?: boolean }[],
  initial?: { id: string; isAgent: boolean } | null,
): CompactFormAssignee | null {
  if (!assigneeId) return null;
  const person = people.find((p) => p.id === assigneeId);
  if (person) return { isAgent: Boolean(person.isAgent) };
  if (initial && initial.id === assigneeId) return { isAgent: initial.isAgent };
  return { isAgent: false };
}

/** Form gọn có đang áp không: luật gọn đúng VÀ người xem chưa bấm "Hiện trường nâng cao". */
export function compactFormActive(compact: boolean, showAdvanced: boolean): boolean {
  return compact && !showAdvanced;
}

/** Ô "Người phụ trách" (khoá như MANAGER_FIELD_KEY ở components/spaces/work-item-manager-field.tsx). */
const MANAGER_KEY = "sys:manager";

/**
 * Ô của mục Chi tiết khi form gọn, ĐÚNG thứ tự spec: Khách hàng · Dự án · Người làm · Người phụ trách · Trạng thái · Ưu tiên ·
 * Ngày làm · Hạn chót. (Tên việc / Mô tả ở trên; Nhắc hạn, % tiến độ, Việc con, Đính kèm & link, Liên kết việc, Bình luận, Lịch sử
 * là các khối riêng của panel.)
 */
export const COMPACT_DETAIL_FIELD_KEYS: readonly string[] = [
  "sys:customer",
  PROJECT_FIELD_KEY,
  "sys:assignee",
  MANAGER_KEY,
  "sys:status",
  "sys:priority",
  "sys:startDate",
  "sys:deadline",
];

/** Ô bị ẩn ở form gọn (để tham chiếu / test) — dữ liệu vẫn giữ. */
export const COMPACT_HIDDEN_FIELD_KEYS: readonly string[] = [
  "sys:epic",
  "sys:projectTargets",
  "sys:itemProduct",
  "sys:estimate",
  "sys:points",
  "sys:release",
  "sys:sprint",
  "sys:timeSpent",
  "sys:reporter",
];

/**
 * Danh sách ô Chi tiết của form gọn: các ô giữ theo thứ tự COMPACT_DETAIL_FIELD_KEYS (chỉ ô có trong `available`), rồi ô tuỳ chỉnh
 * của space (`isCustom`) theo thứ tự cũ — ô tuỳ chỉnh do quản trị space tự thêm, không phải ô agent / Scrum.
 */
export function compactDetailFields<T extends { fieldKey: string }>(
  fields: readonly T[],
  available: (fieldKey: string) => boolean,
  make: (fieldKey: string) => T,
  isCustom: (field: T) => boolean,
): T[] {
  const keep = COMPACT_DETAIL_FIELD_KEYS.filter(available).map((key) => fields.find((f) => f.fieldKey === key) ?? make(key));
  return [...keep, ...fields.filter((f) => isCustom(f) && !COMPACT_DETAIL_FIELD_KEYS.includes(f.fieldKey))];
}
