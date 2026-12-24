import { redirect } from "next/navigation";
import { clientsBase, legacyProfileHref, parseClientParam } from "@/lib/crm/clients-screen-model";

// Link cũ hồ sơ khách /spaces/<space>/customers/<id> (OGS-58 / OGS-210 — hồ sơ 5 tab đã bỏ khỏi màn hình, OGS-247 G6): chuyển về màn Khách
// hàng V6.3, tab Tổng quan với khách đó đang chọn (?tab=info / catalog / commerce cũ → đúng tab mới). Không đọc dữ liệu ở đây: tab đích kiểm
// quyền ở máy chủ — khách ngoài phạm vi vai → "Không có quyền", không lộ tên / số liệu. Dữ liệu khách, hoạt động, bình luận giữ nguyên trong DB.
// Trang Nhãn hàng (customers/<id>/brands/<brandId>) vẫn ở dưới đường dẫn này.

type Params = Promise<{ spaceId: string; customerId: string }>;
type SearchParams = Promise<{ tab?: string | string[] }>;

export default async function LegacyCustomerProfilePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId, customerId }, sp] = await Promise.all([params, searchParams]);
  const id = parseClientParam(customerId);
  redirect(id ? legacyProfileHref(spaceId, id, sp.tab) : clientsBase(spaceId));
}
