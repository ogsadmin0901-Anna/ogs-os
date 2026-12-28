import { redirect } from "next/navigation";
import { clientsBase, legacyProfileHref, parseClientParam } from "@/lib/crm/clients-screen-model";

// Link cũ hồ sơ khách /spaces/<space>/customers/<id> (OGS-58 / OGS-210 — hồ sơ 5 tab đã bỏ khỏi màn hình, OGS-247 G6): chuyển về màn Khách
// hàng (OGS-356: Client Studio 4 tab) với khách đó đang chọn — không có tab → Client 360; ?tab= cũ → tab mới theo bảng chuyển link
// (legacyProfileHref / canonicalClientsSearch), giữ các tham số khác. Không đọc dữ liệu ở đây: trang đích kiểm quyền ở máy chủ — khách ngoài
// phạm vi vai → "Không có quyền", không lộ tên / số liệu. Trang Nhãn hàng (customers/<id>/brands/<brandId>) vẫn ở dưới đường dẫn này.

type Params = Promise<{ spaceId: string; customerId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LegacyCustomerProfilePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId, customerId }, sp] = await Promise.all([params, searchParams]);
  const id = parseClientParam(customerId);
  redirect(id ? legacyProfileHref(spaceId, id, sp) : clientsBase(spaceId));
}
