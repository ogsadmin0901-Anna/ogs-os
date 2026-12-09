// Sự kiện trình duyệt dùng chung của khung app (OGS-74): phím tắt / nút ở chỗ này mở thứ nằm ở chỗ khác mà không cần nối props.

/** Mở ô tìm kiếm (phím "/" hoặc Ctrl/Cmd+K, nút kính lúp trên điện thoại). */
export const OPEN_SEARCH_EVENT = "ogs:open-search";
/** Mở "+ Tạo nhanh" (phím "C"). */
export const OPEN_QUICK_CREATE_EVENT = "ogs:open-quick-create";
/** Mở bảng phím tắt (phím "?"). */
export const OPEN_SHORTCUTS_EVENT = "ogs:open-shortcuts";

export function fireShellEvent(name: string) {
  window.dispatchEvent(new Event(name));
}
