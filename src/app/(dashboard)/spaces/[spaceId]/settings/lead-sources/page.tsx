import { listLeadSources } from "@/actions/crm-leads";
import { LeadSourcesManager } from "@/components/crm/lead-sources-manager";
import { getSpaceConfigAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Danh mục Nguồn lead của space CRM (docs/specs/CRM-lead-dashboard.md 7.1). Sửa: "pipeline.manage" (thiếu → chỉ xem).
export default async function LeadSourcesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.leadSources.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  const [sources, access] = await Promise.all([
    listLeadSources(spaceId).catch(() => null),
    getSpaceConfigAccess(session, spaceId).catch(() => null),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("nguonLead")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          {t("kenhMangKhachVeB")}
        </p>
      </div>
      {sources === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">
          {t("chiSpaceCRMMoiCo")}
        </p>
      ) : (
        <LeadSourcesManager sources={sources} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
      )}
    </div>
  );
}
