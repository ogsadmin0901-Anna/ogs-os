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
/** Mở menu Account dạng sheet (điện thoại — nút "Tài khoản" trong menu Trang chủ của thanh dưới, OGS-214). */
export const OPEN_ACCOUNT_EVENT = "ogs:open-account";
/** OGS-413: vừa tạo / sửa / hủy cuộc họp (nút + Tạo nhanh, chi tiết cuộc họp) → lịch Công việc V3, Lịch W14 tải lại cuộc họp. */
export const MEETINGS_CHANGED_EVENT = "ogs:meetings-changed";
