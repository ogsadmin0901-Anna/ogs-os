import { redirect } from "next/navigation";

// Tab "Workload" của space Scrum (OGS-79, spec 02.4): tải việc theo PIC + năng lực tuần.
// OGS-282: tab đã ẩn khỏi mọi space (src/lib/space-menu-model.ts) — mở thẳng đường dẫn cũ thì chuyển về tab Bảng. Giữ nguyên
// WorkloadView (src/components/projects/workload), action workload.ts và dữ liệu năng lực tuần để bật lại sau: khôi phục trang
// này (nạp getWorkloadFilterOptions rồi hiện <WorkloadView spaceId options />) + thêm mục vào bộ tab.
export default async function SpaceWorkloadPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  redirect(`/spaces/${encodeURIComponent(spaceId)}/board`);
}
