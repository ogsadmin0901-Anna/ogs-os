import { notFound } from "next/navigation";
import { isId } from "@/lib/ids";
import { allWorkPageSession } from "@/lib/all-work/all-work-access";
import { allWorkViewerAccess, loadAllWorkDetail } from "@/lib/all-work/all-work-queries";
import { AllWorkDetail } from "@/components/all-work/all-work-detail";

// Chi tiết việc CHỈ XEM (OGS-141) — mở từ "Tất cả việc" / phạm vi "Toàn công ty" của Việc của tôi. Kiểm quyền "Xem tất cả việc" TRƯỚC
// khi đọc việc (không có quyền → về Việc của tôi). Nằm ngoài /spaces/[spaceId] nên không mở trang của không gian chưa là thành viên.

export default async function AllWorkItemPage({ params }: { params: Promise<{ itemId: string }> }) {
  const session = await allWorkPageSession();
  const { itemId } = await params;
  if (!isId(itemId)) notFound();
  const item = await loadAllWorkDetail(session, itemId);
  if (!item) notFound();
  const access = await allWorkViewerAccess(session, item);
  return <AllWorkDetail item={item} access={access} />;
}
