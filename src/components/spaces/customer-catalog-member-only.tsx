import { getTranslations } from "next-intl/server";
import { getSpaceAccess, type AuthzSession, type SpaceAccessInfo } from "@/lib/authz";

// OGS-238 (review): danh mục khách CRM trong Cài đặt (Giai đoạn bán hàng, Giai đoạn khách hàng, Nguồn khách, Ngành, Trạng thái hồ sơ,
// Dịch vụ, Nhóm khách hàng, Đối tác, Lý do thất bại) đọc / ghi qua lớp quyền của dữ liệu khách (canReadSpace / requireSales — đòi là
// thành viên space, Admin hệ thống luôn qua). Lối riêng của CEO ở Hệ thống › Không gian CHỈ mở phần cấu hình + thành viên & vai trò,
// KHÔNG mở danh mục khách. Vì vậy cờ "được sửa" của các trang này lấy theo getSpaceAccess (cùng lớp với hàm lấy dữ liệu), không lấy
// theo getSpaceConfigAccess; người không là thành viên (vd CEO ở space Finance) thấy câu báo thay vì danh sách rỗng + nút Thêm báo lỗi.

/** Quyền space theo thành viên (như dữ liệu khách). null = không là thành viên / space không tồn tại. */
export function getCustomerCatalogAccess(session: AuthzSession, spaceId: string): Promise<SpaceAccessInfo | null> {
  return getSpaceAccess(session, spaceId).catch(() => null);
}

/** Câu báo thay cho danh mục khách khi người xem không là thành viên space. */
export async function CustomerCatalogMemberOnly() {
  const t = await getTranslations("components.spaces.settingsNav");
  return (
    <p
      data-customer-catalog-member-only
      className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-6 text-center text-[13px] text-amber-800"
    >
      {t("canLaThanhVienDanhMucKhach")}
    </p>
  );
}
