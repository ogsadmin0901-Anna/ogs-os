// Ai thấy thẻ "Ứng dụng đã kết nối" trên trang Hồ sơ (OGS-289). CEO (người giữ quyền cấp lương users.salary_grant — cách hệ thống
// đang xác định CEO) luôn thấy. Người khác chỉ thấy khi đang có ít nhất 1 kết nối, để còn tự ngắt (email + màn Cho phép chỉ tới đây).

export const CEO_CONNECTED_APPS_PERMISSION = "users.salary_grant" as const;

export function showConnectedApps(isCeo: boolean, connectionCount: number): boolean {
  return isCeo || connectionCount > 0;
}
