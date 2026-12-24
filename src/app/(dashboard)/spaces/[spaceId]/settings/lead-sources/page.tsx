import { listLeadSources } from "@/actions/crm-leads";
import { LeadSourcesManager } from "@/components/crm/lead-sources-manager";
import { CustomerCatalogMemberOnly, getCustomerCatalogAccess } from "@/components/spaces/customer-catalog-member-only";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Danh mục Nguồn lead của space CRM (docs/specs/CRM-lead-dashboard.md 7.1). Sửa: "pipeline.manage" (thiếu → chỉ xem).
export default async function LeadSourcesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.leadSources.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  // OGS-238: danh mục khách theo quyền thành viên (như dữ liệu khách) — CEO không là thành viên thấy câu báo, không gọi dữ liệu.
  const access = await getCustomerCatalogAccess(session, spaceId);
  const sources = access ? await listLeadSources(spaceId).catch(() => null) : null;

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("nguonLead")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          {t("kenhMangKhachVeB")}
        </p>
      </div>
      {!access ? (
        <CustomerCatalogMemberOnly />
      ) : sources === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">
          {t("chiSpaceCRMMoiCo")}
        </p>
      ) : (
        <LeadSourcesManager sources={sources} spaceId={spaceId} canManage={access.permissions.includes("pipeline.manage")} />
      )}
    </div>
  );
}
