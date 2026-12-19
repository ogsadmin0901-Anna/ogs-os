import { enforceAreaGate } from "@/lib/rbac/forbidden";

// OGS-166: chuyển trang trong app tới khu này mà thiếu quyền (người có vai trò V6.3) → màn Không có quyền (luật: v63RouteGate ở
// src/lib/app-shell/v63-nav-model.ts). Mở thẳng link đã bị chặn ở layout dashboard (HTTP 403). Người dùng cũ: trang tự kiểm như trước.
export default async function AreaGateLayout({ children }: { children: React.ReactNode }) {
  await enforceAreaGate();
  return children;
}
