import { listCampaignReasons } from "@/actions/crm-campaign";
import { CampaignReasonsManager } from "@/components/crm/campaign/campaign-reasons-manager";
import { CustomerCatalogMemberOnly, getCustomerCatalogAccess } from "@/components/spaces/customer-catalog-member-only";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Danh mục lý do thất bại của chiến dịch (QMSDEV-20). Sửa: "pipeline.manage"; thiếu → chỉ xem.
export default async function CampaignReasonsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.campaignReasons.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  // OGS-238: danh mục khách theo quyền thành viên (như dữ liệu khách) — CEO không là thành viên thấy câu báo, không gọi dữ liệu.
  const access = await getCustomerCatalogAccess(session, spaceId);
  const reasons = access ? await listCampaignReasons(spaceId).catch(() => null) : null;
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("lyDoThatBaiChien")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">{t("chonKhiGhiKetQua")}</p>
      </div>
      {!access ? (
        <CustomerCatalogMemberOnly />
      ) : reasons === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">{t("chiSpaceCRMMoiCo")}</p>
      ) : (
        <CampaignReasonsManager spaceId={spaceId} reasons={reasons} canManage={access.permissions.includes("pipeline.manage")} />
      )}
    </div>
  );
}
