import { Suspense } from "react";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft } from "lucide-react";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { loadBrandPage, type BrandPageData } from "@/lib/crm/brand-page-server";
import { brandPageHref, resolveBrandTab, type BrandTab } from "@/lib/crm/brand-page-model";
import { annexListForBrand } from "@/lib/annexes/annex-server";
import { BannerChip, OsTabs, PageBanner, type OsTab } from "@/components/os/os-ui";
import { UnderConstruction } from "@/components/os/under-construction";
import { ScreenErrorRefresh, ScreenLoading } from "@/components/screen-state";
import { AnnexesTab } from "@/components/finance/annex-ui";
import { CustomerQuotesBlock } from "@/components/sales/customer/customer-quotes-block";

// Trang Nhãn hàng (W25 — OGS-216, Mockup V6.3): mở từ khối Nhãn ở Tổng quan hồ sơ khách và từ cây Danh mục việc. 9 tab (?tab=):
// Tổng quan · Brief đề xuất · Việc trước hợp đồng · Báo giá & xác nhận (khối Báo giá OGS-176, lọc theo Nhãn) · Việc triển khai trước ký ·
// Phụ lục & PRJ (bảng phụ lục OGS-177, lọc theo Nhãn — bấm 1 phụ lục mở /finance/annexes/<id>) · Kế hoạch & ngân sách · Dự án · Vận hành
// thương mại. 7 tab không dùng lại màn cũ hiện "Đang xây dựng" (nội dung ở OGS-211, OGS-199, OGS-200).
// Quyền (máy chủ, mỗi lượt): xem được khách theo OGS-174 + Nhãn thuộc khách + khách thuộc space → không thì 404. Quyền từng tab:
// src/lib/crm/brand-page-model.ts — tab khoá / ẩn / ?tab= sai → Tổng quan, HTML không có nội dung tab đó. Action Báo giá / Phụ lục kiểm lại.

type Params = Promise<{ spaceId: string; customerId: string; brandId: string }>;
type SearchParams = Promise<{ tab?: string | string[] }>;

export default async function BrandPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId, customerId, brandId }, sp, session, t] = await Promise.all([
    params,
    searchParams,
    requireAuth(),
    getTranslations("app.dashboard.spaces.spaceId.customers.customerId.brands.brandId.page"),
  ]);
  const data = await loadBrandPage(session, spaceId, customerId, brandId);
  if (!data) notFound();
  const { customer, brand } = data;
  const tab = resolveBrandTab(sp.tab, data.tabs);
  const label = (key: BrandTab) => t(`tab.${key}`);
  const tabs: OsTab[] = data.tabs.map((e) => ({
    key: e.key,
    label: label(e.key),
    href: brandPageHref(spaceId, customer.id, brand.id, e.key),
    locked: e.state === "locked",
  }));
  return (
    <div data-page="brand" data-brand-tab={tab} className="min-w-0">
      <Link
        href={`/spaces/${spaceId}/customers/${customer.id}`}
        className="mb-1 inline-flex max-w-full items-center gap-1 rounded text-[13px] font-medium text-os-muted hover:text-os-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
      >
        <ChevronLeft size={14} aria-hidden className="shrink-0" />
        <span className="truncate">{t("khach", { name: customer.code ? `${customer.code} · ${customer.name}` : customer.name })}</span>
      </Link>
      <PageBanner title={brand.name} />
      {brand.archived && (
        <p className="-mt-2 mb-3">
          <BannerChip>{t("nhanDaAn")}</BannerChip>
        </p>
      )}
      <OsTabs ariaLabel={t("tabsLabel")} active={tab} tabs={tabs} />
      <Suspense key={tab} fallback={<ScreenLoading variant="table" />}>
        <BrandTabBody tab={tab} title={label(tab)} data={data} session={session} />
      </Suspense>
    </div>
  );
}

async function BrandTabBody({ tab, title, data, session }: { tab: BrandTab; title: string; data: BrandPageData; session: AuthSession }) {
  switch (tab) {
    case "quotes":
      // Khối Báo giá của hồ sơ khách (OGS-176) chỉ hiện Nhãn này — nút / quyền giữ nguyên, máy chủ kiểm lại (quote-server.ts).
      return <CustomerQuotesBlock customerId={data.customer.id} brandId={data.brand.id} />;
    case "annexes": {
      // Đã qua resolveBrandTab (tab khoá → không tới đây); annexListForBrand kiểm lại quyền xem phụ lục.
      try {
        const view = await annexListForBrand(session, data.brand.id);
        return <AnnexesTab annexes={view.annexes} canCreate={view.can.create} prefillTaskId={null} prefillBrandId={data.brand.id} />;
      } catch (err) {
        unstable_rethrow(err);
        console.error("[brand-page] không tải được phụ lục", err);
        return <ScreenErrorRefresh />;
      }
    }
    default:
      return <UnderConstruction title={title} tab />;
  }
}
