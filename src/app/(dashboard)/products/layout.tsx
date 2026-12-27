import { enforceAreaGate } from "@/lib/rbac/forbidden";

// OGS-267 bổ sung: Products chỉ CEO — chuyển trang trong app tới /products mà không được xem Products → màn Không có quyền (luật:
// v63RouteGate kind "products" ở src/lib/app-shell/v63-nav-model.ts, áp cho MỌI người). Mở thẳng link đã bị chặn ở layout dashboard
// (HTTP 403); trang tự kiểm lại.
export default async function AreaGateLayout({ children }: { children: React.ReactNode }) {
  await enforceAreaGate();
  return children;
}
