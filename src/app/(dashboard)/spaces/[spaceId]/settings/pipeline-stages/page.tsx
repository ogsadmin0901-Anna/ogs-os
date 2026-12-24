import { getPipelineStages } from "@/actions/crm";
import { PipelineStagesManager } from "@/components/spaces/pipeline-stages-manager";
import { CustomerCatalogMemberOnly, getCustomerCatalogAccess } from "@/components/spaces/customer-catalog-member-only";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

export default async function PipelineStagesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.pipelineStages.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  // OGS-238: danh mục khách theo quyền thành viên (như dữ liệu khách) — CEO không là thành viên thấy câu báo, không gọi dữ liệu.
  const access = await getCustomerCatalogAccess(session, spaceId);
  const stages = access ? await getPipelineStages(spaceId) : null;

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("pipelineStages")}</h1>
        <p className="text-[13px] text-slate-500 mt-1">
          {t("manageTheSalesFunnelStages")}
        </p>
      </div>

      {access && stages ? (
        <PipelineStagesManager stages={stages} spaceId={spaceId} canManage={access.permissions.includes("pipeline.manage")} />
      ) : (
        <CustomerCatalogMemberOnly />
      )}
    </div>
  );
}
