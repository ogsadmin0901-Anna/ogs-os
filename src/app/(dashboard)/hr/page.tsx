import { redirect } from "next/navigation";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { defaultHrHref } from "@/lib/hr/people-nav-model";

// OGS-416: /hr (đích của mục People ở menu V6.3, thanh dưới điện thoại và mục 06 của menu cũ) → tab mặc định của khung People: Tổng quan
// nếu xem được Trang chủ People, không thì Nhân viên. Thiếu quyền vào khu People → chặn như mọi trang /hr (requireHrDirectoryPage).
export default async function HrPage() {
  const { session, viewer } = await requireHrDirectoryPage();
  redirect(defaultHrHref(await loadHrNavAccess(session, viewer)));
}
