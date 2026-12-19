import type { ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { OsTabs } from "@/components/os/os-ui";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { BankTab, ContractsTab, ExpensesTab, InvoicesTab, LocksTab, VendorsTab } from "@/components/finance/finance-tabs";
import { PnlTab } from "@/components/finance/pnl-tab";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { getFinLocale } from "@/lib/finance/fin-locale";
import { finMessages, type FinLocale } from "@/lib/finance/pnl-i18n";
import { parsePnlFilters, parsePnlPeriod } from "@/lib/finance/pnl-model";
import { loadPeriodLogRows, loadPnlView } from "@/lib/finance/pnl-queries";
import { FINANCE_TABS, parseFinanceTab, type FinanceTab } from "@/lib/finance/finance-catalog";
import type { FinanceViewer } from "@/lib/finance/finance-model";
import {
  loadBankRows,
  loadContractRows,
  loadExpenseRows,
  loadFinanceOptions,
  loadInvoiceRows,
  loadPeriodRows,
  loadVendorRows,
} from "@/lib/finance/finance-queries";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { AnnexesTab } from "@/components/finance/annex-ui";
import { annexListFor } from "@/lib/annexes/annex-server";
import { getTranslations } from "next-intl/server";

// 05 · Báo cáo & Tài chính (OGS-69 FIN-01/02): các tab trên URL (?tab=) — Hợp đồng · Phụ lục V6.3 (OGS-177) · Hóa đơn · Khoản chi · Giao dịch NH · Nhà cung cấp
// · Khóa kỳ. Máy chủ kiểm finance.view TRƯỚC khi đọc gì; không có quyền → "Không có quyền", HTML không có con số nào.
// Nút Thêm / Sửa / Xóa / Chốt kỳ chỉ khi có finance.manage (action kiểm lại). Lỗi tải → thông báo + Thử lại.
// OGS-85: tab "Doanh thu / Chi phí / Lợi nhuận" (?tab=pnl&period=&customer=&project=&service=&source=&cc=) và nhật ký Khóa kỳ; 2 tab này
// song ngữ VI / EN theo ngôn ngữ chung của người dùng (OGS-73). ?tab=expenses&edit=<id> mở sẵn form sửa khoản chi (link từ khối Chưa phân loại).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function FinancePage({ searchParams }: { searchParams: SearchParams }) {
  const tr = await getTranslations("app.dashboard.finance.page");
  const raw = await searchParams;
  const params = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const tab = parseFinanceTab(params.tab);
  const session = await requireAuth();
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) {
    return <ScreenForbidden title={tr("banKhongCoQuyenXem")} message={tr("canQuyenXemFinanceNeu")} />;
  }
  const locale = await getFinLocale();
  const t = finMessages(locale);
  const tTab = await getTranslations("common.financeTab");
  const tabs = FINANCE_TABS.map((x) => ({ key: x.key, label: tTab(x.key), href: `/finance?tab=${x.key}` }));
  let body: ReactNode;
  try {
    body = await renderTab(tab, viewer, params, locale, session);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[finance] tải tab lỗi", err);
    body =
      tab === "pnl" ? (
        <ScreenErrorRefresh title={t.errorTitle} message={t.errorMessage} />
      ) : (
        <ScreenErrorRefresh message={tr("coLoiKhiDocDu")} />
      );
  }
  return (
    <div className="min-w-0">
      <OsTabs tabs={tabs} active={tab} ariaLabel={tr("finance")} />
      {body}
    </div>
  );
}

async function renderTab(tab: FinanceTab, viewer: FinanceViewer, params: Record<string, string | undefined>, locale: FinLocale, session: AuthSession) {
  const canManage = viewer.canManage;
  // Lựa chọn cho form (dự án, cost center, NCC, hợp đồng, BNK) chỉ nạp khi người xem được thêm / sửa.
  const options = () => (canManage ? loadFinanceOptions() : Promise.resolve(null));
  switch (tab) {
    case "contracts": {
      const [rows, opts] = await Promise.all([loadContractRows(), options()]);
      return <ContractsTab rows={rows} options={opts} canManage={canManage} />;
    }
    case "annexes": {
      // OGS-177: ?tab=annexes&task=<id việc Soạn phụ lục> mở sẵn hộp Tạo phụ lục, tự điền theo việc.
      const view = await annexListFor(session);
      return <AnnexesTab annexes={view.annexes} canCreate={view.can.create} prefillTaskId={params.task ?? null} />;
    }
    case "invoices": {
      const [rows, opts] = await Promise.all([loadInvoiceRows(), options()]);
      return <InvoicesTab rows={rows} options={opts} canManage={canManage} />;
    }
    case "expenses": {
      const [rows, opts] = await Promise.all([loadExpenseRows(), options()]);
      return <ExpensesTab rows={rows} options={opts} canManage={canManage} editId={params.edit ?? null} />;
    }
    case "bank":
      return <BankTab rows={await loadBankRows()} canManage={canManage} />;
    case "vendors":
      return <VendorsTab rows={await loadVendorRows()} canManage={canManage} />;
    case "locks": {
      const [rows, logs] = await Promise.all([loadPeriodRows(), canManage ? loadPeriodLogRows() : Promise.resolve(null)]);
      return <LocksTab rows={rows} canManage={canManage} logs={logs} locale={locale} />;
    }
    case "pnl": {
      const now = new Date();
      const view = await loadPnlView(parsePnlPeriod(params.period, now), parsePnlFilters(params));
      return <PnlTab view={view} locale={locale} nowIso={now.toISOString()} />;
    }
  }
}
