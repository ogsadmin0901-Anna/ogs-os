import { ScreenLoading } from "@/components/screen-state";

// Chuyển trang: khung xám theo dáng trang (OGS-74 / UX-05) thay vòng quay — khung app (sidebar, thanh trên, thanh đáy) giữ nguyên,
// không nháy trắng. Trang có loading.tsx riêng thì dùng của trang đó.
export default function Loading() {
  return <ScreenLoading variant="page" rows={6} label="Đang tải trang…" className="pt-1" />;
}
