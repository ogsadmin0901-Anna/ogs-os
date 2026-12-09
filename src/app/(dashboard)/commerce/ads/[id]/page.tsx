import { notFound, unstable_rethrow } from "next/navigation";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { AdsCampaignDetailView } from "@/components/commerce/ads-detail";
import { actionErrorMessage } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { commerceViewerOf } from "@/lib/commerce/commerce-access";
import { ct } from "@/lib/commerce/commerce-i18n";
import { loadAdsCampaignDetail, loadAdsFormOptions } from "@/lib/commerce/commerce-queries";
import { requireAuth } from "@/lib/require-auth";

// Chi tiết chiến dịch Media Ads (OGS-81): thông tin, ngân sách & hiệu quả, số liệu theo ngày (tay / CSV), Log thay đổi.
// Máy chủ kiểm commerce.view trước khi đọc; không có quyền → "Không có quyền", không có số nào.

export default async function CommerceAdsCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireAuth();
  const viewer = await commerceViewerOf(session.user.id);
  if (!viewer.canView) return <ScreenForbidden title={ct("page.forbiddenTitle")} message={ct("page.forbiddenHint")} />;
  if (!isId(id)) notFound();
  try {
    const [detail, formOptions] = await Promise.all([loadAdsCampaignDetail(id), viewer.canManage ? loadAdsFormOptions() : null]);
    return <AdsCampaignDetailView {...detail} canManage={viewer.canManage} formOptions={formOptions} />;
  } catch (err) {
    unstable_rethrow(err);
    if (actionErrorMessage(err) === ct("msg.campaignNotFound")) notFound();
    console.error("[commerce] chi tiết chiến dịch lỗi", err);
    return <ScreenErrorRefresh message={ct("page.loadError")} />;
  }
}
