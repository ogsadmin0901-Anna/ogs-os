import { getLocale } from "next-intl/server";
import { notFound, unstable_rethrow } from "next/navigation";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { AdsCampaignDetailView } from "@/components/commerce/ads-detail";
import { CommerceLocaleProvider } from "@/components/commerce/commerce-locale";
import { actionErrorMessage } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { commerceViewerOf } from "@/lib/commerce/commerce-access";
import { ct } from "@/lib/commerce/commerce-i18n";
import { parseCommerceLocale } from "@/lib/commerce/commerce-locale";
import { loadAdsCampaignDetail, loadAdsFormOptions } from "@/lib/commerce/commerce-queries";
import { requireAuth } from "@/lib/require-auth";

// Chi tiết chiến dịch Media Ads (OGS-81): thông tin, ngân sách & hiệu quả, số liệu theo ngày (tay / CSV), Log thay đổi.
// Máy chủ kiểm commerce.view trước khi đọc; không có quyền → "Không có quyền", không có số nào. Ngôn ngữ: lựa chọn chung VI | EN (OGS-73).

export default async function CommerceAdsCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [session, appLocale] = await Promise.all([requireAuth(), getLocale()]);
  const locale = parseCommerceLocale(appLocale);
  const viewer = await commerceViewerOf(session.user.id);
  if (!viewer.canView) return <ScreenForbidden title={ct("page.forbiddenTitle", undefined, locale)} message={ct("page.forbiddenHint", undefined, locale)} />;
  if (!isId(id)) notFound();
  try {
    const [detail, formOptions] = await Promise.all([loadAdsCampaignDetail(id), viewer.canManage ? loadAdsFormOptions() : null]);
    return (
      <CommerceLocaleProvider locale={locale}>
        <AdsCampaignDetailView {...detail} canManage={viewer.canManage} formOptions={formOptions} />
      </CommerceLocaleProvider>
    );
  } catch (err) {
    unstable_rethrow(err);
    if (actionErrorMessage(err) === ct("msg.campaignNotFound")) notFound();
    console.error("[commerce] chi tiết chiến dịch lỗi", err);
    return <ScreenErrorRefresh message={ct("page.loadError", undefined, locale)} />;
  }
}
