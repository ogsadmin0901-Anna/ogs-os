import { getPipelineStages } from "@/actions/crm";
import { PipelineStagesManager } from "@/components/spaces/pipeline-stages-manager";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

export default async function PipelineStagesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const [stages, access] = await Promise.all([
    getPipelineStages(spaceId),
    // Thêm / sửa / xoá stage = "pipeline.manage" (server kiểm lại) — thiếu quyền → chỉ xem.
    getSpaceAccess(session, spaceId).catch(() => null),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Pipeline Stages</h1>
        <p className="text-[13px] text-slate-500 mt-1">
          Manage the sales funnel stages. Deals move through these stages from left to right.
        </p>
      </div>

      <PipelineStagesManager stages={stages} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
    </div>
  );
}
