// Nhóm khách hàng + Product line khách đã dùng (EXC-2176) — THUẦN (server, client, test): chip trên thẻ Kanban, ô chọn nhóm,
// so danh sách Product line, giá trị ghi lịch sử. Test: customer-group-model.test.ts.

/** Thẻ Kanban hiện tối đa bấy nhiêu chip Product line, còn lại ghi "+n" (spec mục 7, PO chốt Q4). */
export const CARD_PRODUCT_LINE_MAX = 3;
/** Số Product line tối đa gắn cho 1 khách (chặn gửi danh sách vô hạn). */
export const PRODUCT_LINES_PER_CUSTOMER_MAX = 100;

/** Lịch sử đổi thông tin khách: lưu sẵn TÊN lúc đổi (nhóm / line có thể bị đổi tên, xoá sau đó). */
export const CUSTOMER_GROUP_FIELD = "customerGroup";
export const PRODUCT_LINES_FIELD = "productLines";

export const NO_GROUP_LABEL = "Chưa có nhóm";
export const EMPTY_GROUPS = "Chưa có nhóm khách nào";
export const GROUP_NOT_FOUND = "Nhóm khách không còn — tải lại trang rồi chọn lại";
export const PRODUCT_LINE_NOT_FOUND = "Có Product line vừa bị xoá — tải lại trang rồi chọn lại";

export interface GroupRef {
  id: string;
  name: string;
  active: boolean;
}

/** Chip Product line trên thẻ: tối đa `max` tên đầu + số còn lại ("+n"); không có thì rỗng (thẻ không hiện gì). */
export function productLineChips(names: readonly string[], max = CARD_PRODUCT_LINE_MAX): { shown: string[]; more: number } {
  const shown = names.slice(0, Math.max(0, max));
  return { shown, more: names.length - shown.length };
}

/** Sắp tên Product line theo ABC tiếng Việt (thẻ, panel, lịch sử cùng thứ tự). */
export function sortNamesVi(names: readonly string[]): string[] {
  return [...names].sort((a, b) => a.localeCompare(b, "vi"));
}

/** Bỏ trùng + giữ thứ tự id Product line client gửi. */
export function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** Hai danh sách id giống nhau (không kể thứ tự / trùng) → không đổi gì, không ghi lịch sử. */
export function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

/** Giá trị ghi lịch sử cho danh sách tên: "A, B" theo ABC; rỗng → null ("trống"). Cắt 1000 ký tự như cột log. */
export function namesLogValue(names: readonly string[]): string | null {
  return names.length === 0 ? null : sortNamesVi(names).join(", ").slice(0, 1000);
}

/** Tên nhóm trùng trong space (không phân biệt hoa thường / dấu cách thừa); `exceptId` = nhóm đang sửa. */
export function isDuplicateGroupName(name: string, groups: readonly { id: string; name: string }[], exceptId?: string): boolean {
  const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return groups.some((g) => g.id !== exceptId && key(g.name) === key(name));
}

/**
 * Lựa chọn ô "Nhóm khách" của 1 khách: "Chưa có nhóm" + nhóm đang dùng; nhóm đã ngừng dùng chỉ hiện khi khách đang ở nhóm đó
 * (giữ đúng giá trị đang có, như ô Nguồn khách).
 */
export function groupSelectOptions(groups: readonly GroupRef[], currentId: string | null | undefined): { value: string; label: string }[] {
  return [
    { value: "", label: NO_GROUP_LABEL },
    ...groups.filter((g) => g.active || g.id === currentId).map((g) => ({ value: g.id, label: g.name })),
  ];
}
