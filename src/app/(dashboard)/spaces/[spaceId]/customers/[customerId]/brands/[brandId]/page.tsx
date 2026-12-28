import { Suspense } from "react";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { countOpenBrandTasks, loadBrandFlow, loadBrandPage, loadBrandTasks, type BrandPageData } from "@/lib/crm/brand-page-server";
import { brandPageHref, resolveBrandTab, type BrandTab } from "@/lib/crm/brand-page-model";
import { annexListForBrand } from "@/lib/annexes/annex-server";
import { brandBudgetViewFor } from "@/lib/budgets/budget-server";
import { loadCustomerFinance } from "@/lib/finance/customer-finance";
import { BannerChip, OsTabs, PageBanner, SectionCard, type OsTab } from "@/components/os/os-ui";
import { UnderConstruction } from "@/components/os/under-construction";
import { ScreenErrorRefresh, ScreenLoading } from "@/components/screen-state";
import { CustomerFinanceTab } from "@/components/finance/customer-finance-tab";
import { BrandOverview } from "@/components/sales/brand/brand-overview";
import { BrandTaskTable } from "@/components/sales/brand/brand-task-table";
import { BrandQuotesPanel } from "@/components/sales/brand/brand-quotes-panel";
import { BrandAnnexPanel } from "@/components/sales/brand/brand-annex-panel";
import { BrandBudgetPanel } from "@/components/sales/brand/brand-budget-panel";
import { BrandLockLine } from "@/components/sales/brand/brand-steps";
import { BrandBriefPanel } from "@/components/sales/brand/brand-brief-panel";
import { brandBriefFor } from "@/lib/crm/brand-brief-server";
import { BrandOpsPanel } from "@/components/sales/brand/brand-ops-panel";
import { loadBrandOpsView } from "@/lib/ecom-ops/ecom-ops-server";
import { proposalDraftFor } from "@/lib/crm/proposal-draft-server";
import { BrandSalesTargetPanel } from "@/components/sales/brand/brand-sales-target-panel";
import { brandSalesViewFor } from "@/lib/crm/brand-sales-target-server";
import { canDeleteClients } from "@/lib/crm/client-delete-server";
import { BrandDeleteMenu } from "@/components/sales/brand/brand-delete-menu";

// Trang Nhãn hàng (W25 — OGS-216, Mockup V6.3): mở từ khối Nhãn ở Tổng quan hồ sơ khách và từ cây Danh mục việc. 9 tab (?tab=):
// Tổng quan · Brief đề xuất · Việc trước hợp đồng · Báo giá & xác nhận (khối Báo giá OGS-176, lọc theo Nhãn) · Việc triển khai trước ký ·
// Phụ lục & PRJ (bảng phụ lục OGS-177, lọc theo Nhãn — bấm 1 phụ lục mở /finance/annexes/<id>) · Kế hoạch & ngân sách · Dự án · Vận hành
// thương mại. OGS-211: nội dung tab 1, 3, 4, 5, 6, 7 (luồng ra tiền 7 bước); OGS-199: tab Brief đề xuất (form 35 mã, Kênh, Đối thủ,
// Dịch vụ, theme — API /api/v1/brands/<id>/brief); Dự án, Vận hành thương mại vẫn "Đang xây dựng" (TASK-0233/0234). OGS-213: tab thứ 10
// "Mục tiêu GMV/NMV" (Mục tiêu NMV của Nhãn — upload file mục tiêu năm, nhập số thực tế, % đạt, chart; API /api/v1/brands/<id>/sales-targets).
// OGS-215: tab thứ 11 "Vận hành sàn" (bật tắt sàn × nhóm của mẫu E-com, PRJ, Sinh kỳ này).
// Quyền (máy chủ, mỗi lượt): xem được khách theo OGS-174 + Nhãn thuộc khách + khách thuộc space → không thì 404. Quyền từng tab:
// src/lib/crm/brand-page-model.ts — tab khoá / ẩn / ?tab= sai → Tổng quan, HTML không có nội dung tab đó. Action Báo giá / Phụ lục kiểm lại.
// OGS-322: nút ⋯ (Xoá nhãn) cạnh dòng "Khách → Nhãn" — chỉ CEO V6.3 (canDeleteClients); máy chủ kiểm lại khi xoá.

type Params = Promise<{ spaceId: string; customerId: string; brandId: string }>;
type SearchParams = Promise<{ tab?: string | string[] }>;

export default async function BrandPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId, customerId, brandId }, sp, session, t] = await Promise.all([
    params,
    searchParams,
    requireAuth(),
    getTranslations("app.dashboard.spaces.spaceId.customers.customerId.brands.brandId.page"),
  ]);
  const [data, canDelete] = await Promise.all([loadBrandPage(session, spaceId, customerId, brandId), canDeleteClients(session)]);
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
      <PageBanner title={brand.name} className="mb-1" />
      <div className="mb-[var(--os-block-gap)] flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-[13px] text-os-muted" data-brand-subtitle>
          <Link href={`/spaces/${spaceId}/customers/${customer.id}`} className="font-medium text-os-ink hover:underline">
            {customer.code ? t("khachCoMa", { name: customer.name, code: customer.code }) : customer.name}
          </Link>
          {" → "}
          {brand.name}
        </p>
        {canDelete && (
          <div className="shrink-0" data-brand-actions>
            <BrandDeleteMenu
              spaceId={spaceId}
              brand={{ id: brand.id, name: brand.name }}
              customer={{ id: customer.id, name: customer.name, code: customer.code ?? null }}
            />
          </div>
        )}
      </div>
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
  try {
    return await renderTab(tab, title, data, session);
  } catch (err) {
    unstable_rethrow(err);
    console.error(`[brand-page] không tải được tab ${tab}`, err);
    return <ScreenErrorRefresh />;
  }
}

/** Nội dung 1 tab — mọi dữ liệu đọc ở máy chủ sau khi loadBrandPage đã kiểm quyền xem khách + Nhãn + quyền tab (resolveBrandTab). */
async function renderTab(tab: BrandTab, title: string, data: BrandPageData, session: AuthSession) {
  const t = await getTranslations("components.sales.brandPage");
  switch (tab) {
    case "overview": {
      const [flow, openTasks] = await Promise.all([loadBrandFlow(session, data), countOpenBrandTasks(session, data)]);
      return <BrandOverview data={data} flow={flow.flow} openTasks={openTasks} projectCount={flow.projectCount} projects={flow.projects} />;
    }
    case "pre-contract":
    case "pre-sign": {
      const flow = await loadBrandFlow(session, data);
      if (tab === "pre-sign" && !flow.flow.confirmed) {
        return (
          <SectionCard title={title}>
            <BrandLockLine tone="warning">{t("tasks.tab5Khoa")}</BrandLockLine>
          </SectionCard>
        );
      }
      const tasks = await loadBrandTasks(session, data, flow.milestone);
      return tab === "pre-contract" ? (
        <BrandTaskTable rows={tasks.preContract} title={title} note={t("tasks.tab3GhiChu")} />
      ) : (
        <BrandTaskTable rows={tasks.preSign} title={title} note={t("tasks.tab5GhiChu")} />
      );
    }
    case "brief": {
      // Đã qua resolveBrandTab (tab khoá → không tới đây, không tải brief); brandBriefFor kiểm lại quyền (isCommercialScope + canOpenCustomer).
      // OGS-200: khối Bản DRAFT chỉ tải khi can_draft (CEO / Manager rà báo giá) — proposalDraftFor kiểm lại quyền.
      const brief = await brandBriefFor(session, data.brand.id);
      const draft = brief.can_draft ? await proposalDraftFor(session, data.brand.id) : null;
      return <BrandBriefPanel initial={brief} initialDraft={draft} />;
    }
    case "quotes":
      // Khối Báo giá OGS-176 sắp lại theo Mockup — nút / quyền giữ nguyên, máy chủ kiểm lại (quote-server.ts).
      return <BrandQuotesPanel customerId={data.customer.id} brandId={data.brand.id} />;
    case "annexes": {
      // Đã qua resolveBrandTab (tab khoá → không tới đây); annexListForBrand kiểm lại quyền xem phụ lục.
      const [view, flow, finance] = await Promise.all([
        annexListForBrand(session, data.brand.id),
        loadBrandFlow(session, data),
        loadCustomerFinance(data.customer.spaceId, data.customer.id, { brandId: data.brand.id }).catch((err: unknown) => {
          // Không có quyền "Xem hợp đồng & thanh toán khách" của space → chỉ ẩn khối này.
          if (err instanceof ActionError) return null;
          throw err;
        }),
      ]);
      return (
        <>
          <BrandAnnexPanel
            brandId={data.brand.id}
            annexes={view.annexes}
            can={view.can}
            confirmation={flow.confirmation ? { version: flow.confirmation.version, appendixTaskId: flow.confirmation.appendixTaskId } : null}
          />
          <SectionCard title={t("annex.hopDongThanhToan")} subtitle={t("annex.hopDongGoiY")}>
            {finance ? <CustomerFinanceTab data={finance} /> : <p className="text-[13px] text-os-muted">{t("annex.khongQuyenHopDong")}</p>}
          </SectionCard>
        </>
      );
    }
    case "plan-budget":
      return <BrandBudgetPanel view={await brandBudgetViewFor(session, data.brand.id)} />;
    case "sales-target":
      // Đã qua resolveBrandTab (Finance / People không có tab này); brandSalesViewFor kiểm lại quyền (vai + mở được khách của Nhãn).
      return <BrandSalesTargetPanel initial={await brandSalesViewFor(session, data.brand.id)} />;
    case "ops":
      // OGS-215: Vận hành sàn — lưới bật tắt sàn × nhóm + PRJ; lưu / Sinh kỳ này kiểm lại quyền Manager / Admin ở action.
      return (
        <BrandOpsPanel
          brandId={data.brand.id}
          view={await loadBrandOpsView(session, { id: data.brand.id, customerId: data.customer.id, spaceId: data.customer.spaceId })}
        />
      );
    default:
      return <UnderConstruction title={title} tab />;
  }
}
