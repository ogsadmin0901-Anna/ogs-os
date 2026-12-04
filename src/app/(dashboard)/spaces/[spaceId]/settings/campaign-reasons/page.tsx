import { listCampaignReasons } from "@/actions/crm-campaign";
import { CampaignReasonsManager } from "@/components/crm/campaign/campaign-reasons-manager";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

// Danh mục lý do thất bại của chiến dịch (QMSDEV-20). Sửa: "pipeline.manage"; thiếu → chỉ xem.
export default async function CampaignReasonsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const [reasons, access] = await Promise.all([listCampaignReasons(spaceId).catch(() => null), getSpaceAccess(session, spaceId).catch(() => null)]);
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Lý do thất bại (Chiến dịch)</h1>
        <p className="mt-1 text-[13px] text-slate-500">Chọn khi ghi kết quả “Không có nhu cầu” cho khách trong chiến dịch — dùng để thống kê lý do thất bại.</p>
      </div>
      {reasons === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">Chỉ space CRM mới có chiến dịch.</p>
      ) : (
        <CampaignReasonsManager spaceId={spaceId} reasons={reasons} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
      )}
    </div>
  );
}
