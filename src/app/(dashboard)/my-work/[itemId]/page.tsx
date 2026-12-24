import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { loadMyWorkItem } from "@/lib/my-work-item/my-work-item-server";
import { SpacePermissionsProvider } from "@/components/spaces/space-permissions-context";
import { MyWorkItemDetail } from "@/components/my-work-item/my-work-item-detail";
import { MyWorkItemUnavailable } from "@/components/my-work-item/my-work-item-back";

// OGS-242: màn chi tiết việc GỌN cho người làm — mở từ Việc của tôi / Lịch / Thông báo. Nằm ngoài /spaces/[spaceId] nên không có thanh
// tab của không gian. Luật xem như trang việc trong không gian (src/lib/my-work-item/my-work-item-server.ts); không xem được → 1 câu chung
// "Không tìm thấy việc hoặc bạn không có quyền xem" (không lộ nội dung). Story / Bug / Epic / việc của Agent AI → chuyển sang trang cũ.

export default async function MyWorkItemPage({ params }: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await params;
  const session = await requireAuth();
  const result = await loadMyWorkItem(session, itemId);
  if (result.kind === "redirect") redirect(result.href);
  if (result.kind === "denied") return <MyWorkItemUnavailable />;
  const { permissions, ...data } = result.data;
  return (
    <SpacePermissionsProvider spaceId={data.spaceId} userId={data.viewerId} permissions={permissions}>
      <MyWorkItemDetail {...data} />
    </SpacePermissionsProvider>
  );
}
