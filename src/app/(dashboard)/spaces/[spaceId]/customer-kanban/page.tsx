import { redirect } from "next/navigation";
import type { SearchParams } from "@/components/crm/crm-page-utils";

// Đường dẫn cũ của Kanban khách hàng (EXC-1953). EXC-2191: Kanban là kiểu xem mở sẵn của trang Khách hàng → chuyển sang đó,
// giữ nguyên bộ lọc (owner / src / prov / grp / q) để link cũ ở Cài đặt, bình luận, dấu trang vẫn mở đúng.
export default async function CustomerKanbanRedirect({ params, searchParams }: { params: Promise<{ spaceId: string }>; searchParams: SearchParams }) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    // Bỏ ?view (nếu có) để rơi vào kiểu xem Kanban (kiểu mở sẵn).
    if (key === "view" || value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) qs.append(key, v);
  }
  const query = qs.toString();
  redirect(`/spaces/${encodeURIComponent(spaceId)}/customers${query ? `?${query}` : ""}`);
}
