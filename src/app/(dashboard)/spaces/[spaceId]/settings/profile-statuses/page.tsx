import { listCustomerCatalog } from "@/actions/crm-customer-catalogs";
import { CustomerCatalogManager } from "@/components/crm/customer-catalog-manager";
import { CATALOG_LABELS } from "@/lib/crm/customer-catalog-model";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

// Cài đặt CRM → Trạng thái hồ sơ (OGS-57). Giống trang Nguồn lead: sửa cần quản trị space CRM ("pipeline.manage"), thiếu → chỉ xem.
export default async function ProfileStatusesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const [items, access] = await Promise.all([
    listCustomerCatalog("profileStatus", spaceId).catch(() => null),
    getSpaceAccess(session, spaceId).catch(() => null),
  ]);
  const labels = CATALOG_LABELS.profileStatus;

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{labels.title}</h1>
        <p className="mt-1 text-[13px] text-slate-500">{labels.intro}</p>
      </div>
      {items === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          Chỉ space CRM mới có danh mục này.
        </p>
      ) : (
        <CustomerCatalogManager kind="profileStatus" items={items} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
      )}
    </div>
  );
}
