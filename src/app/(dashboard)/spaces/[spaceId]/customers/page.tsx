import { getLeadOptions } from "@/actions/crm-leads";
import { getCustomerExcelMeta, type CustomerExcelMeta } from "@/actions/crm-customer-excel";
import { getCustomerListSnapshot } from "@/actions/crm-customer-list";
import { getSpace, getSpaceMembers } from "@/actions/spaces";
import { getSystemUserIds, withoutSystemUsers } from "@/lib/system-users-server";
import { customerPicPeople } from "@/lib/crm/customer-pic-filter";
import { CustomerList } from "@/components/spaces/customer-list";
import { vnDateOnly } from "@/lib/vn-time";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { getCustomerPageCrmLookups } from "@/actions/crm-customer-stages";
import { isSystemAdmin } from "@/lib/permissions";
import { customerImportHref } from "@/lib/import/customer-import-view";

// Trang Khách hàng: kiểu xem Danh sách | Sheet (EXC-2027). OGS-16: bỏ tab B2B, Kanban, Bản đồ — mọi khách (cả khách B2B cũ)
// hiện chung 1 danh sách; không có ?view=sheet (kể cả link cũ ?view=kanban / map, ?tab=b2b) → luôn mở Danh sách.
// View sẵn + bộ lọc (?preset, f, sort, pic, src, st, ind, view) do danh sách đọc thẳng từ URL (useUrlState — OGS-63) → Back / Forward luôn đúng URL đang có.
export default async function CustomersPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const [{ spaceId }, session] = await Promise.all([params, requireAuth()]);
  const [snapshot, members, leadOptions, excelMeta, space, access, systemIds, crm] = await Promise.all([
    // Khách + chỉ số (deal mở, tương tác gần nhất — chỉ space CRM; lỗi máy chủ → null, danh sách gắn cờ thay vì ẩn cột) + giá trị
    // trường tuỳ chỉnh (cột ẩn / hiện). Kéo xuống để làm mới (OGS-113) chạy lại trang → bản mới; Thử lại gọi lại action này ở client.
    getCustomerListSnapshot(spaceId),
    getSpaceMembers(spaceId).then(withoutSystemUsers),
    // Nguồn lead + nhóm khách cho cột, bộ lọc, form khách.
    getLeadOptions(spaceId),
    // Quyền + danh mục cho Import / Export Excel (space không phải CRM → null, ẩn nút).
    getCustomerExcelMeta(spaceId).catch((): CustomerExcelMeta | null => null),
    getSpace(spaceId),
    // Cờ UI (server kiểm lại): thêm khách theo vai trò; sửa / xoá THEO TỪNG khách (của mình / của người khác —
    // src/lib/crm/customer-permissions.ts); không đọc được space → không quyền gì.
    getSpaceAccess(session, spaceId).catch(() => null),
    getSystemUserIds(),
    // Stage + Product line cho cột Sheet; null = người xem không phải thành viên space CRM (ẩn cột Stage).
    getCustomerPageCrmLookups(spaceId),
  ]);
  const memberOptions = members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }));
  const perms = access?.permissions ?? [];

  return (
    <CustomerList
      snapshot={snapshot}
      members={memberOptions}
      // Ô lọc PIC (EXC-1987): thành viên + người đã rời space còn phụ trách khách; bỏ bot / admin.
      picPeople={customerPicPeople(memberOptions, snapshot.customers, systemIds)}
      spaceId={spaceId}
      leadOptions={leadOptions}
      excelMeta={excelMeta}
      spaceKey={space?.key}
      today={vnDateOnly().toISOString().slice(0, 10)}
      crmLookups={crm}
      // Mục "Nhập khách" (OGS-113 gộp 2 nút): Admin hệ thống ở space CRM → Cài đặt CRM → Nhập khách (OGS-92, trang + action kiểm lại ở
      // máy chủ); người khác có quyền nhập → hộp nhập Excel (excelMeta.canImport). Màn "Nhập từ SALES Sheet" của OGS-91 đã bỏ (10/12).
      customerImportHref={isSystemAdmin(session) && space?.type === "CRM" ? customerImportHref(spaceId) : null}
      can={{ create: perms.includes("customer.create"), permissions: perms.filter((p) => p.startsWith("customer.")), meId: session.user.id }}
    />
  );
}
