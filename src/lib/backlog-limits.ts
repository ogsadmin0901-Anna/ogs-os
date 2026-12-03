// Giới hạn chung của các thao tác hàng loạt trên Backlog / Timeline (xếp hạng, chuyển sprint, đổi trạng thái, xoá nhiều việc).
// File thuần — client dùng để chặn trước, server dùng để kiểm lại.

/** Số việc tối đa mỗi lần gửi lên trong 1 thao tác hàng loạt. */
export const BACKLOG_IDS_MAX = 1000;
