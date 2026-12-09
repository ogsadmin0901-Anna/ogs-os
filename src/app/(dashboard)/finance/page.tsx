import type { ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { OsTabs } from "@/components/os/os-ui";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { BankTab, ContractsTab, ExpensesTab, InvoicesTab, LocksTab, VendorsTab } from "@/components/finance/finance-tabs";
import { financeViewerOf } from "@/lib/finance/finance-access";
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
import { requireAuth } from "@/lib/require-auth";

// 05 · Báo cáo & Tài chính (OGS-69 FIN-01/02): 6 tab trên URL (?tab=) — Hợp đồng · Hóa đơn · Khoản chi · Giao dịch NH · Nhà cung cấp
// · Khóa kỳ. Máy chủ kiểm finance.view TRƯỚC khi đọc gì; không có quyền → "Không có quyền", HTML không có con số nào.
// Nút Thêm / Sửa / Xóa / Chốt kỳ chỉ khi có finance.manage (action kiểm lại). Lỗi tải → thông báo + Thử lại.

type SearchParams = Promise<{ tab?: string }>;

export default async function FinancePage({ searchParams }: { searchParams: SearchParams }) {
  const tab = parseFinanceTab((await searchParams).tab);
  const session = await requireAuth();
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) {
    return <ScreenForbidden title="Bạn không có quyền xem Finance" message="Cần quyền Xem Finance. Nếu cần, hãy nhờ quản trị viên gán vai trò Kế toán." />;
  }
  const tabs = FINANCE_TABS.map((t) => ({ key: t.key, label: t.label, href: `/finance?tab=${t.key}` }));
  let body: ReactNode;
  try {
    body = await renderTab(tab, viewer);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[finance] tải tab lỗi", err);
    body = <ScreenErrorRefresh message="Có lỗi khi đọc dữ liệu Finance. Bấm Thử lại — nếu vẫn lỗi, hãy báo quản trị viên." />;
  }
  return (
    <div className="min-w-0">
      <OsTabs tabs={tabs} active={tab} ariaLabel="Finance" />
      {body}
    </div>
  );
}

async function renderTab(tab: FinanceTab, viewer: FinanceViewer) {
  const canManage = viewer.canManage;
  // Lựa chọn cho form (dự án, cost center, NCC, hợp đồng, BNK) chỉ nạp khi người xem được thêm / sửa.
  const options = () => (canManage ? loadFinanceOptions() : Promise.resolve(null));
  switch (tab) {
    case "contracts": {
      const [rows, opts] = await Promise.all([loadContractRows(), options()]);
      return <ContractsTab rows={rows} options={opts} canManage={canManage} />;
    }
    case "invoices": {
      const [rows, opts] = await Promise.all([loadInvoiceRows(), options()]);
      return <InvoicesTab rows={rows} options={opts} canManage={canManage} />;
    }
    case "expenses": {
      const [rows, opts] = await Promise.all([loadExpenseRows(), options()]);
      return <ExpensesTab rows={rows} options={opts} canManage={canManage} />;
    }
    case "bank":
      return <BankTab rows={await loadBankRows()} canManage={canManage} />;
    case "vendors":
      return <VendorsTab rows={await loadVendorRows()} canManage={canManage} />;
    case "locks":
      return <LocksTab rows={await loadPeriodRows()} canManage={canManage} />;
  }
}
