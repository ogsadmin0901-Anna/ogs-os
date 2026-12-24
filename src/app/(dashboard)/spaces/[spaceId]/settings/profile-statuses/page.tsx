import { listCustomerCatalog } from "@/actions/crm-customer-catalogs";
import { CustomerCatalogManager } from "@/components/crm/customer-catalog-manager";
import { CustomerCatalogMemberOnly, getCustomerCatalogAccess } from "@/components/spaces/customer-catalog-member-only";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Cài đặt CRM → Trạng thái hồ sơ (OGS-57). Giống trang Nguồn lead: sửa cần quản trị space CRM ("pipeline.manage"), thiếu → chỉ xem.
export default async function ProfileStatusesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.profileStatuses.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  // OGS-238: danh mục khách theo quyền thành viên (như dữ liệu khách) — CEO không là thành viên thấy câu báo, không gọi dữ liệu.
  const access = await getCustomerCatalogAccess(session, spaceId);
  const items = access ? await listCustomerCatalog("profileStatus", spaceId).catch(() => null) : null;
  const tlCrm = await getTranslations("common.crmLabels");
  const labels = { title: tlCrm("catalog.profileStatus.title"), intro: tlCrm("catalog.profileStatus.intro") };

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{labels.title}</h1>
        <p className="mt-1 text-[13px] text-slate-500">{labels.intro}</p>
      </div>
      {!access ? (
        <CustomerCatalogMemberOnly />
      ) : items === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          {t("chiSpaceCRMMoiCo")}
        </p>
      ) : (
        <CustomerCatalogManager kind="profileStatus" items={items} spaceId={spaceId} canManage={access.permissions.includes("pipeline.manage")} />
      )}
    </div>
  );
}
