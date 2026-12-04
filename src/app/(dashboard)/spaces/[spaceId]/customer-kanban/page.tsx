import { redirect } from "next/navigation";

// Đường dẫn cũ của Kanban khách hàng (EXC-1953). OGS-16: đã bỏ Kanban → chuyển về trang Khách hàng (mở Danh sách) để link
// cũ ở bình luận, dấu trang không bị lỗi. Bộ lọc của Kanban (owner / src / prov / grp / q) không áp cho Danh sách nên bỏ.
export default async function CustomerKanbanRedirect({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  redirect(`/spaces/${encodeURIComponent(spaceId)}/customers`);
}
