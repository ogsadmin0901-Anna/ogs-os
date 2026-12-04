import { getCustomers } from "@/actions/crm";
import { getLeadOptions } from "@/actions/crm-leads";
import { getCustomerExcelMeta, type CustomerExcelMeta } from "@/actions/crm-customer-excel";
import { getCustomerListMetrics } from "@/actions/crm-customer-metrics";
import { getCustomerListFieldValues } from "@/actions/custom-fields";
import { getSpace, getSpaceMembers } from "@/actions/spaces";
import { getSystemUserIds, withoutSystemUsers } from "@/lib/system-users-server";
import { customerPicPeople } from "@/lib/crm/customer-pic-filter";
import { CustomerList } from "@/components/spaces/customer-list";
import type { CustomerListMetrics } from "@/actions/crm-customer-metrics";
import { vnDateOnly } from "@/lib/vn-time";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { getCustomerPageCrmLookups } from "@/actions/crm-customer-stages";
import { parseCustomerListTab, parseCustomerPageView } from "@/lib/crm/customer-profile";
import { effectiveStageId } from "@/lib/crm/customer-stage-model";
import type { SearchParams } from "@/components/crm/crm-page-utils";
import { CustomerKanbanView } from "./kanban-view";
import { CustomerMapView } from "./map-view";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Trang Khách hàng: tab Khách hàng | B2B (EXC-2178) + kiểu xem Danh sách | Sheet | Kanban (EXC-2191, góp ý binh.lt 02/12).
// Không có ?view → Kanban với người dùng được Kanban (thành viên space CRM), còn lại → Danh sách / Sheet đã nhớ trên trình
// duyệt. Kanban và danh sách nạp dữ liệu riêng.
// ?view=map (EXC-2219) → Bản đồ ghim khách có vị trí, cùng tab + bộ lọc + quyền với Kanban.
export default async function CustomersPage({ params, searchParams }: { params: Promise<{ spaceId: string }>; searchParams: SearchParams }) {
  const [{ spaceId }, sp, session] = await Promise.all([params, searchParams, requireAuth()]);
  const rawTab = first(sp.tab);
  const rawView = first(sp.view);
  const crmPromise = getCustomerPageCrmLookups(spaceId);
  // Chỉ phải chờ quyền Kanban khi đường dẫn chưa chỉ rõ Danh sách / Sheet.
  const special = rawView !== "list" && rawView !== "sheet" ? parseCustomerPageView(rawView, (await crmPromise) !== null) : null;
  if (special === "kanban") return <CustomerKanbanView spaceId={spaceId} sp={sp} tab={parseCustomerListTab(rawTab)} />;
  if (special === "map") return <CustomerMapView spaceId={spaceId} sp={sp} tab={parseCustomerListTab(rawTab)} />;
  const [rawCustomers, members, metrics, leadOptions, excelMeta, space, access, fieldData, systemIds, crm] = await Promise.all([
    getCustomers(spaceId),
    getSpaceMembers(spaceId).then(withoutSystemUsers),
    // Chỉ số (deal mở, tương tác gần nhất) chỉ có ở space CRM — space khác / không phải thành viên → bỏ trống cột.
    getCustomerListMetrics(spaceId).catch((): CustomerListMetrics => ({ salesVisible: false, byCustomer: {} })),
    // Nguồn lead + nhóm khách cho cột, bộ lọc, form khách.
    getLeadOptions(spaceId),
    // Quyền + danh mục cho Import / Export Excel (space không phải CRM → null, ẩn nút).
    getCustomerExcelMeta(spaceId).catch((): CustomerExcelMeta | null => null),
    getSpace(spaceId),
    // Cờ UI (server kiểm lại): thêm khách theo vai trò; sửa / xoá THEO TỪNG khách (của mình / của người khác —
    // src/lib/crm/customer-permissions.ts); không đọc được space → không quyền gì.
    getSpaceAccess(session, spaceId).catch(() => null),
    // Trường tuỳ chỉnh + giá trị của cả danh sách (cột ẩn / hiện, 1 truy vấn cho cả trang).
    getCustomerListFieldValues(spaceId),
    getSystemUserIds(),
    crmPromise,
  ]);
  // Cột Stage của Sheet: khách chưa xếp stage hiện ở stage đầu (như Kanban).
  const customers = crm ? rawCustomers.map((c) => ({ ...c, customerStageId: effectiveStageId(c.customerStageId, crm.stages) })) : rawCustomers;
  const memberOptions = members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }));
  const perms = access?.permissions ?? [];

  return (
    <CustomerList
      customers={customers}
      members={memberOptions}
      // Ô lọc PIC (EXC-1987): thành viên + người đã rời space còn phụ trách khách; bỏ bot / admin.
      picPeople={customerPicPeople(memberOptions, customers, systemIds)}
      spaceId={spaceId}
      metrics={metrics.byCustomer}
      showSales={metrics.salesVisible}
      leadOptions={leadOptions}
      customFields={fieldData.fields}
      fieldValues={fieldData.values}
      excelMeta={excelMeta}
      spaceKey={space?.key}
      today={vnDateOnly().toISOString().slice(0, 10)}
      initialQuery={{ f: first(sp.f), sort: first(sp.sort), tab: rawTab, view: rawView }}
      canKanban={crm !== null}
      crmLookups={crm}
      can={{ create: perms.includes("customer.create"), permissions: perms.filter((p) => p.startsWith("customer.")), meId: session.user.id }}
    />
  );
}
