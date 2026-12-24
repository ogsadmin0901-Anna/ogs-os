import { getPipelineStages } from "@/actions/crm";
import { PipelineStagesManager } from "@/components/spaces/pipeline-stages-manager";
import { getSpaceConfigAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

export default async function PipelineStagesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.pipelineStages.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  const [stages, access] = await Promise.all([
    getPipelineStages(spaceId),
    // Thêm / sửa / xoá stage = "pipeline.manage" (server kiểm lại) — thiếu quyền → chỉ xem.
    getSpaceConfigAccess(session, spaceId).catch(() => null),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("pipelineStages")}</h1>
        <p className="text-[13px] text-slate-500 mt-1">
          {t("manageTheSalesFunnelStages")}
        </p>
      </div>

      <PipelineStagesManager stages={stages} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
    </div>
  );
}
