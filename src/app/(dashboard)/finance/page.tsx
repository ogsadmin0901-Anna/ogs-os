import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { forbidden, redirect, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenErrorRefresh } from "@/components/screen-state";
import { VendorsTab } from "@/components/finance/finance-tabs";
import { PeriodLocksTab } from "@/components/finance/period-locks-tab";
import { ExpensesV4Tab } from "@/components/finance/expense-v4-tabs";
import { BankReconTab, BankTransactionsTab } from "@/components/finance/bank-v4-tabs";
import { DepositsTab } from "@/components/finance/deposit-tab";
import { loadDepositTabData } from "@/lib/finance/deposit-queries";
import { RevenueAnnexesTab, RevenueContractsTab, RevenueInvoicesTab } from "@/components/finance/revenue-v4-tabs";
import { PnlTab } from "@/components/finance/pnl-tab";
import { FinanceFrame, FinanceUnderConstruction } from "@/components/finance/finance-frame";
import { FinanceDashboard } from "@/components/finance/finance-dashboard";
import { FinWorkTab } from "@/components/finance/fin-work-tab";
import { ArApTab } from "@/components/finance/arap-v4-tabs";
import { FinWorkingFilesTab } from "@/components/finance/fin-working-files-tab";
import { canApproveFinExpense, canUseFinanceBankSheet, canViewFinanceRecon, financeViewerOf } from "@/lib/finance/finance-access";
import { getFinLocale } from "@/lib/finance/fin-locale";
import { finMessages, type FinLocale } from "@/lib/finance/pnl-i18n";
import { parsePnlFilters, parsePnlPeriod } from "@/lib/finance/pnl-model";
import { loadPnlView } from "@/lib/finance/pnl-queries";
import { loadPeriodCloseView } from "@/lib/finance/period-close-queries";
import {
  ARAP_ANCHOR,
  FINANCE_HIDDEN_TABS,
  FINANCE_PLACEHOLDER_TABS,
  FINANCE_RECON_SUBTABS,
  FINANCE_RECON_TABS,
  FINANCE_TABS,
  FINANCE_WORKING_FILE_TABS,
  needsReconPermission,
  parseFinanceLocation,
  subtabsOf,
  type FinanceLocation,
} from "@/lib/finance/finance-catalog";
import {
  currentMonthRange,
  financeHref,
  frameFieldsOf,
  monthOfYmd,
  parseFinanceFilters,
  pickScopeValue,
  scopeValueMatches,
  type FinanceFilters,
} from "@/lib/finance/finance-filter-model";
import { cleanArApQuery, isArApAlert, parseAsOf, vendorOptionsOf } from "@/lib/finance/arap-tab-model";
import { bankPeriodMonths, bankPeriodOfRange, isBankReconStatus, parseBankAccount } from "@/lib/finance/bank-tab-model";
import { isYearPeriod, yearPeriodOptions } from "@/lib/finance/finance-year-period";
import { parseBankMatch } from "@/lib/finance/revenue-tab-model";
import { pnlPeriodKeyOf, type DashAlertTarget } from "@/lib/finance/finance-dashboard-model";
import type { FinanceViewer } from "@/lib/finance/finance-model";
import { loadArApAging, loadFinanceOptions, loadReconciliation, loadSubCategoryRows, loadVendorRows } from "@/lib/finance/finance-queries";
import { SubCategoriesTab } from "@/components/finance/sub-categories-tab";
import {
  loadBankTabView,
  loadContractListFor,
  loadDashboardView,
  loadExpenseBudget,
  loadExpenseRowsFor,
  loadLegacyAnnexRowsFor,
  loadRevenueInvoiceRows,
  loadScopeOptions,
} from "@/lib/finance/finance-v63-queries";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { annexListFor } from "@/lib/annexes/annex-server";
import { canSeeWorkingFiles, loadFinWorkingFiles } from "@/lib/working-files/working-file-server";
import { vnYmd } from "@/lib/calendar-time";
import { FIN_WORK_PREFS_COOKIE, cleanFinWorkAnchor, parseFinWorkPrefs } from "@/lib/finance/fin-work-model";
import { loadFinWork } from "@/lib/finance/fin-work-server";
import { canViewFinDeleteLog } from "@/lib/finance/fin-delete-log-server";

// /finance V6.3 (OGS-201, màn W09): 9 tab ĐÚNG thứ tự Dashboard · Tasks · Revenue & Invoice · Expense & Payment · Bank Transactions ·
// Bank Reconciliation · AR & AP Tracker · P&L · Financial Model 2027 (?tab=, mục con ?sub=). Màn cũ (OGS-69 / 85 / 177) dùng lại làm tab /
// mục con; link cũ ?tab=contracts|appendices|invoices|expenses|bank|vendors|period-lock|pnl mở đúng chỗ mới (finance-catalog.ts).
// Bộ lọc chung Client · Brand · Status · From–To trên URL (finance-filter-model.ts) — tab đang mở đọc lại theo bộ lọc.
// Quyền: máy chủ kiểm finance.view TRƯỚC khi đọc gì; không có → 403 (forbidden() + luật đường dẫn /finance ở v63-nav-model.ts), HTML không
// có con số nào. Xem: CEO (cũ + V6.3), Finance / Kế toán, Admin. Nút Thêm / Sửa / Xóa / Chốt kỳ chỉ khi có finance.manage (action kiểm lại).
// Lỗi tải → thông báo + Thử lại. ?tab=expense&sub=expenses&edit=<id> mở sẵn form sửa khoản chi (link từ khối Chưa phân loại của P&L).
// OGS-202: Bank Reconciliation + AR & AP Tracker cần thêm quyền riêng finance.recon.view (ceo, v63_ceo, v63_fin, accountant; Admin qua
// bypass): không có → 2 tab ẩn khỏi thanh tab, mở thẳng ?tab=reconciliation|arap → 403 (loader cũng tự kiểm lại).
// OGS-203: nút Nhập Thu / Nhập Chi (chỉ finance.manage) mở tab Hóa đơn / Khoản chi với ?new=1 → form mở sẵn; nút Xuất Excel (finance.view)
// tải file 6 mục đích theo bộ lọc đang chọn (GET /api/finance/export — máy chủ kiểm quyền lại).
// OGS-302: tab Working File (?tab=files) — chỉ CEO / vai gộp Tài chính & Nhân sự thấy; người khác (kể cả Admin, Kế toán) → ẩn tab, mở thẳng
// → 403; action Working File cũng tự chặn.
// OGS-395: tab Giao dịch NH + Đối soát có thêm nút "Nhập từ Sheet" + "Xuất Excel (FO)" (file FO sheet 05 + 06) — chỉ quyền riêng
// finance.bank.sheet (CEO, Finance; Admin qua bypass; Kế toán không thấy); action / route xuất kiểm lại.
// OGS-396 (FIN Studio V4): tab Công việc (?tab=tasks) + Working File (?tab=files) dựng lại theo bố cục Client Studio V3 — Công việc: FinWorkTab
// (kỳ + 4 thẻ + Weekly progress + nhóm PIC, thanh lọc chung ẨN ở tab này — frameFieldsOf); Working File: FinWorkingFilesTab (6 cột, Type,
// Sửa cột theo từng người, Xuất CSV). Trang Nhân sự /hr/files giữ WorkingFilesTab cũ.
// OGS-402 (FIN Studio V4): tab Doanh thu & Hóa đơn — Hóa đơn: 4 thẻ KPI + bảng 12 cột + drawer, kỳ theo ngày ghi nhận, lọc phụ Khớp NH
// (?match=), nút Xuất CSV; Hợp đồng: chỉ hợp đồng chính; Phụ lục: phụ lục V6.3 + phụ lục cũ (revenue-v4-tabs.tsx).
// OGS-401 (FIN Studio V4): tab Tổng quan — 4 KPI, Thu / Chi thực tế, biểu đồ, P&L nhanh, Việc cần xử lý (finance-dashboard.tsx); ô Kỳ báo cáo
// chọn tháng (ghi From–To).
// OGS-403 (FIN Studio V4): tab Chi phí & Thanh toán — Khoản chi: 4 thẻ KPI + khối Budget theo Cost Center/kỳ + bảng 12 cột + drawer (37 cột FO,
// đợt chi, lịch sử duyệt, Duyệt / Từ chối của CEO), lọc Status tự tính, nút Xuất CSV (expense-v4-tabs.tsx). Nhà cung cấp, Sub-category giữ
// màn đang có (Sub-category không có thanh lọc chung).
// OGS-404 (FIN Studio V4 Tab 5): Giao dịch NH + Đối soát gộp thành tab "Ngân hàng & Đối soát" (?tab=bank) 2 sub-tab Giao dịch | Đối soát
// (bank-v4-tabs.tsx). Link cũ ?tab=reconciliation → chuyển hướng sang ?tab=bank&sub=reconciliation; ?tab=bank cũ mở sub-tab Giao dịch.
// Sub-tab Đối soát cần finance.recon.view (thiếu → ẩn sub-tab, mở thẳng → 403). Ô Kỳ (1 tháng) + Tài khoản (?account=) + Trạng thái đối soát.
// OGS-405 (FIN Studio V4 Tab 6): tab "Phải thu & Phải trả" (?tab=arap) 2 sub-tab AR | AP (arap-v4-tabs.tsx) — Ngày báo cáo (?asof=, mặc định
// hôm nay) + Client / Brand + Trạng thái (4 cảnh báo) + NCC (?vendor=, chỉ AP) + ô tìm (?q=); số = buildArApAging (cùng Tổng quan + CEO).
// Vẫn cần finance.recon.view (như tab Công nợ cũ). Xuất CSV / Excel "Bảng đang xem" theo đúng các ô lọc này.
// OGS-406 (FIN Studio V4): tab P&L — Báo cáo: 4 KPI + bảng 7 cột × 12 dòng + Kiểm tổng + Cần kiểm trước khóa kỳ (pnl-tab.tsx); Khóa kỳ:
// checklist, xin mở lại kỳ có CEO duyệt + nhật ký (period-locks-tab.tsx).
// OGS-438: nút "Nhật ký xoá" ở hàng nút đầu trang (mọi tab) — chỉ CEO V6.3 người thật (canViewFinDeleteLog); trang /finance/deleted-log tự kiểm lại.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function FinancePage({ searchParams }: { searchParams: SearchParams }) {
  const tr = await getTranslations("app.dashboard.finance.page");
  const raw = await searchParams;
  const params = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const session = await requireAuth();
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) forbidden();
  // OGS-404: link cũ tab Đối soát → sub-tab Đối soát của tab Ngân hàng & Đối soát (giữ các tham số khác).
  if (params.tab === "reconciliation") {
    const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === "string"));
    q.set("tab", "bank");
    q.set("sub", "reconciliation");
    redirect(`/finance?${q.toString()}`);
  }

  const now = new Date();
  const loc = parseFinanceLocation(params.tab, params.sub);
  const canRecon = await canViewFinanceRecon(session.user.id);
  if (!canRecon && needsReconPermission(loc)) forbidden();
  // OGS-395: 2 nút Nhập từ Sheet / Xuất Excel (FO) — quyền riêng finance.bank.sheet (CEO, Finance; Kế toán không), chỉ tab Ngân hàng & Đối soát (OGS-404).
  const canBankSheet = loc.tab === "bank" && (await canUseFinanceBankSheet(session.user.id));
  // OGS-432: nút "Duyệt các khoản FO đã Approved" — chỉ CEO (quyền duyệt khoản chi có sẵn), tab Chi phí & Thanh toán › Khoản chi.
  const canFoBatch = loc.tab === "expense" && loc.sub === "expenses" && (await canApproveFinExpense(session.user.id));
  const canFiles = await canSeeWorkingFiles(session);
  const canDeletedLog = await canViewFinDeleteLog(session);
  // OGS-302: Working File chỉ CEO / vai gộp Tài chính & Nhân sự — người khác không thấy tab, mở thẳng ?tab=files → 403.
  if (!canFiles && FINANCE_WORKING_FILE_TABS.includes(loc.tab)) forbidden();
  const filters = parseFinanceFilters(params, loc, now);
  const defaults = currentMonthRange(now);
  // OGS-396: tab Công việc ẩn thanh lọc chung (bộ lọc riêng trong tab).
  const fields = frameFieldsOf(loc);
  const locale = await getFinLocale();
  const t = finMessages(locale);
  const [tTab, tSub] = await Promise.all([getTranslations("common.financeTab"), getTranslations("common.financeSub")]);
  // OGS-250: tab ẩn (Mô hình tài chính 2027) không lên thanh tab — chỉ gỡ khỏi giao diện.
  const tabs = FINANCE_TABS.filter((x) => canRecon || !FINANCE_RECON_TABS.includes(x.key))
    .filter((x) => !FINANCE_HIDDEN_TABS.includes(x.key))
    .filter((x) => canFiles || !FINANCE_WORKING_FILE_TABS.includes(x.key))
    .map((x) => ({
    key: x.key,
    label: tTab(x.key),
    href: financeHref({ tab: x.key, sub: null }, filters, defaults),
  }));
  // OGS-405: Ngày báo cáo của tab Phải thu & Phải trả (giữ khi đổi sub-tab AR | AP). Khai báo TRƯỚC subtabs: map chạy ngay khi render.
  const arapTab = loc.tab === "arap";
  const today = vnYmd(now);
  const asOf = parseAsOf(params.asof, today);
  // OGS-404: sub-tab Đối soát ẩn với người thiếu finance.recon.view.
  const subtabs = subtabsOf(loc.tab)
    .filter((sub) => canRecon || !FINANCE_RECON_SUBTABS.includes(sub))
    .map((sub) => ({
      key: sub,
      label: tSub(sub),
      href: `${financeHref({ tab: loc.tab, sub }, filters, defaults)}${arapTab && asOf !== today ? `&asof=${asOf}` : ""}`,
    }));
  // OGS-404: Kỳ của tab Ngân hàng & Đối soát = tháng của ngày Từ; Tài khoản riêng của tab. OGS-434: Từ–Đến trọn 1 năm → kỳ cả năm.
  const bankTab = loc.tab === "bank";
  const bankAccount = bankTab ? parseBankAccount(params.account) : null;
  const bankPeriod = bankPeriodOfRange(filters.from, filters.to);
  const bankYear = isYearPeriod(bankPeriod);

  let body: ReactNode;
  let options: Awaited<ReturnType<typeof loadScopeOptions>> | null = null;
  let bankAccounts: string[] = [];
  let arapVendors: { value: string; label: string }[] = [];
  try {
    [body, options] = await Promise.all([
      renderTab(loc, filters, viewer, params, locale, session, now, canRecon, {
        onBankAccounts: (accounts) => {
          bankAccounts = accounts;
        },
        onArApVendors: (vendors) => {
          arapVendors = vendors;
        },
      }),
      fields.scope ? loadScopeOptions() : null,
    ]);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[finance] tải tab lỗi", err);
    body =
      loc.tab === "pnl" ? (
        <ScreenErrorRefresh title={t.errorTitle} message={t.errorMessage} />
      ) : (
        <ScreenErrorRefresh message={tr("coLoiKhiDocDu")} />
      );
  }
  const newHref = (tab: "revenue" | "expense", sub: "invoices" | "expenses") => `${financeHref({ tab, sub }, filters, defaults)}&new=1`;
  const revenueInvoices = loc.tab === "revenue" && loc.sub === "invoices";
  const expenseList = loc.tab === "expense" && loc.sub === "expenses";
  return (
    <FinanceFrame
      actions={{
        newInvoiceHref: viewer.canManage ? newHref("revenue", "invoices") : null,
        newExpenseHref: viewer.canManage ? newHref("expense", "expenses") : null,
        // OGS-249: Nhập Excel hóa đơn — ai được Nhập Thu thì được nhập.
        importInvoices: viewer.canManage && loc.tab === "revenue" && loc.sub === "invoices",
        // OGS-250: Nhập sao kê Excel (file theo cột sheet 05) — chỉ finance.manage, tab Ngân hàng & Đối soát (cả 2 sub-tab — OGS-404).
        importBank: viewer.canManage && loc.tab === "bank",
        // OGS-432: Nhập khoản chi (file FO sheet 04) — finance.manage; Duyệt một lượt khoản FO Approved — chỉ CEO.
        importExpenses: viewer.canManage && expenseList,
        approveFoBatch: canFoBatch,
        bankSheet: canBankSheet,
        // OGS-402: Xuất CSV (cùng bộ lọc + quyền với Xuất Excel) — tab Doanh thu & Hóa đơn > Hóa đơn.
        // OGS-403: + tab Chi phí & Thanh toán > Khoản chi (file 37 cột FO sheet 04). OGS-404: + tab Ngân hàng & Đối soát.
        // OGS-405: + tab Phải thu & Phải trả (8 cột + cột FO, theo Ngày báo cáo / Trạng thái / NCC / ô tìm).
        exportCsv: revenueInvoices || expenseList || bankTab || arapTab,
        deletedLog: canDeletedLog,
      }}
      bankMatch={revenueInvoices ? parseBankMatch(params.match) : undefined}
      bankFilters={
        bankTab
          ? {
              period: bankPeriod,
              periods: bankPeriodMonths(monthOfYmd(defaults.from), bankYear ? undefined : bankPeriod),
              years: yearPeriodOptions(monthOfYmd(defaults.from), bankYear ? bankPeriod : null),
              account: bankAccount,
              accounts: bankAccounts,
            }
          : undefined
      }
      arapFilters={
        arapTab
          ? { asOf, today, vendor: loc.sub === "ap" ? pickScopeValue(params.vendor) : null, vendors: loc.sub === "ap" ? arapVendors : null }
          : undefined
      }
      tabs={tabs}
      activeTab={loc.tab}
      subtabs={subtabs}
      activeSub={loc.sub}
      fields={fields}
      filters={filters}
      defaults={defaults}
      options={options}
    >
      {body}
    </FinanceFrame>
  );
}

async function renderTab(
  loc: FinanceLocation,
  filters: FinanceFilters,
  viewer: FinanceViewer,
  params: Record<string, string | undefined>,
  locale: FinLocale,
  session: AuthSession,
  now: Date,
  canRecon: boolean,
  report: {
    /** OGS-404: báo danh sách tài khoản (ô Tài khoản của khung) khi dựng tab Ngân hàng & Đối soát. */
    onBankAccounts: (accounts: string[]) => void;
    /** OGS-405: báo danh sách nhà cung cấp (ô NCC của khung) khi dựng sub-tab Phải trả. */
    onArApVendors: (vendors: { value: string; label: string }[]) => void;
  },
): Promise<ReactNode> {
  const { onBankAccounts, onArApVendors } = report;
  const canManage = viewer.canManage;
  // Lựa chọn cho form (dự án, cost center, NCC, hợp đồng, BNK) chỉ nạp khi người xem được thêm / sửa.
  const options = () => (canManage ? loadFinanceOptions() : Promise.resolve(null));
  if (FINANCE_PLACEHOLDER_TABS.includes(loc.tab)) return <FinanceUnderConstruction />;
  switch (loc.tab) {
    case "dashboard": {
      // OGS-401: nút của "Việc cần xử lý" giữ bộ lọc chung; Xem AR / AP, Đối soát cần finance.recon.view → không có quyền: ẩn nút (null).
      const view = await loadDashboardView(filters);
      const defaults = currentMonthRange(now);
      const href = (tab: FinanceLocation["tab"], sub: FinanceLocation["sub"]) => financeHref({ tab, sub }, filters, defaults);
      const links: Record<DashAlertTarget, string | null> = {
        // OGS-405: AR / AP là 2 sub-tab của tab Phải thu & Phải trả.
        ar: canRecon ? `${href("arap", "ar")}#${ARAP_ANCHOR.ar}` : null,
        ap: canRecon ? `${href("arap", "ap")}#${ARAP_ANCHOR.ap}` : null,
        // OGS-404: sub-tab Đối soát của tab Ngân hàng & Đối soát.
        recon: canRecon ? href("bank", "reconciliation") : null,
        invoices: href("revenue", "invoices"),
        expenses: href("expense", "expenses"),
      };
      const pnlHref = `${href("pnl", "report")}&period=${pnlPeriodKeyOf(view.range)}`;
      // OGS-449: link từ ô Tổng tiền sang sub-tab Tiền gửi & CCTG (cùng kỳ).
      return <FinanceDashboard view={view} locale={locale} links={links} pnlHref={pnlHref} depositsHref={href("bank", "deposits")} />;
    }
    case "tasks": {
      // OGS-396: kỳ đã lưu của người xem (cookie riêng tab) + ?date= (ngày mốc) — mặc định Tuần chứa hôm nay.
      const prefs = parseFinWorkPrefs((await cookies()).get(FIN_WORK_PREFS_COOKIE)?.value);
      const work = await loadFinWork(session, { view: prefs.view, anchor: cleanFinWorkAnchor(params.date, vnYmd(now)), now });
      return <FinWorkTab initial={work} canEdit={session.user.role !== "SYSTEM"} />;
    }
    case "revenue": {
      if (loc.sub === "contracts") {
        // OGS-402: chỉ hợp đồng chính (record Client Studio, cùng id) — phụ lục cũ ở sub-tab Phụ lục.
        const [rows, opts] = await Promise.all([loadContractListFor(filters), options()]);
        return <RevenueContractsTab rows={rows} options={opts} canManage={canManage} />;
      }
      if (loc.sub === "annexes") {
        // OGS-368: phụ lục mới sinh cùng Project (không còn Tạo phụ lục riêng). Phụ lục có sẵn Client + Brand.
        // OGS-402 (G2): + phụ lục cũ (fin_contract loại Phụ lục), cột Hợp đồng theo liên kết DB.
        const [view, legacy] = await Promise.all([annexListFor(session, filters.status), loadLegacyAnnexRowsFor(filters)]);
        const annexes = view.annexes.filter((a) => scopeValueMatches(filters.client, a.client_id) && scopeValueMatches(filters.brand, a.brand_id));
        return <RevenueAnnexesTab annexes={annexes} legacy={legacy} />;
      }
      const [rows, opts] = await Promise.all([loadRevenueInvoiceRows(filters, parseBankMatch(params.match)), options()]);
      // ?new=1 (nút Nhập Thu) → form mở sẵn; key đổi theo ?new để bấm lại khi đang ở tab vẫn mở form.
      return (
        <RevenueInvoicesTab
          key={params.new ?? "list"}
          rows={rows}
          range={{ from: filters.from, to: filters.to }}
          options={opts}
          canManage={canManage}
          openNew={params.new === "1"}
        />
      );
    }
    case "expense": {
      if (loc.sub === "vendors") return <VendorsTab rows={await loadVendorRows()} canManage={canManage} />;
      // OGS-338: danh mục Sub-category + cột "Nhóm CEO" (chỉ finance.manage sửa, chỉ Category Payroll).
      if (loc.sub === "subcategories") return <SubCategoriesTab rows={await loadSubCategoryRows()} canManage={canManage} />;
      const editId = params.edit ?? null;
      // OGS-403: bảng + 4 thẻ KPI cùng loader (kỳ theo ngày chi, Client / Brand, Status tự tính); khối Budget theo kỳ.
      const [rows, budget, opts] = await Promise.all([loadExpenseRowsFor(filters, editId), loadExpenseBudget(filters), options()]);
      return (
        <ExpensesV4Tab key={params.new ?? "list"} rows={rows} budget={budget} options={opts} canManage={canManage} editId={editId} openNew={params.new === "1"} />
      );
    }
    case "bank": {
      // OGS-404: 1 tab, 2 sub-tab. Kỳ = tháng của ngày Từ (OGS-434: hoặc cả năm); ?account= lọc giao dịch (KPI + đối chiếu số dư chỉ khi Tất cả); ?status= 4 trạng thái.
      const account = parseBankAccount(params.account);
      const status = isBankReconStatus(filters.status) ? filters.status : null;
      if (loc.sub === "reconciliation") {
        // OGS-250: bảng A + bảng B của sheet 06 (loader tự kiểm finance.recon.view). Lựa chọn của form thêm dòng khớp chỉ nạp khi có finance.manage.
        const [view, recon] = await Promise.all([loadBankTabView(filters, account), loadReconciliation({ withOptions: canManage })]);
        onBankAccounts(view.accounts);
        return <BankReconTab view={view} recon={recon} status={status} accountSelected={!!account} canManage={canManage} />;
      }
      if (loc.sub === "deposits") {
        // OGS-449: sổ Tiền gửi & CCTG + 4 ô tại ngày cuối kỳ (Tài khoản thanh toán = Cuối kỳ của tab). Lựa chọn của form chỉ nạp khi có finance.manage.
        const [view, deposits] = await Promise.all([loadBankTabView(filters, account), loadDepositTabData(canManage)]);
        onBankAccounts(view.accounts);
        return <DepositsTab bank={view} data={deposits} accountSelected={!!account} canManage={canManage} />;
      }
      const view = await loadBankTabView(filters, account);
      onBankAccounts(view.accounts);
      return <BankTransactionsTab view={view} status={status} accountSelected={!!account} canManage={canManage} />;
    }
    case "arap": {
      // OGS-405: cùng hàm buildArApAging với Tổng quan + CEO (loader kiểm finance.recon.view); lọc Trạng thái / NCC / ô tìm ở arap-tab-model.ts.
      const today = vnYmd(now);
      const side = loc.sub === "ap" ? "ap" : "ar";
      const view = await loadArApAging(filters, parseAsOf(params.asof, today));
      if (side === "ap") onArApVendors(vendorOptionsOf(view.ap.rows));
      const filter = { status: isArApAlert(filters.status) ? filters.status : null, vendor: side === "ap" ? pickScopeValue(params.vendor) : null, q: cleanArApQuery(params.q) };
      return <ArApTab key={`${side}:${view.asOf}`} view={view} side={side} filter={filter} today={today} canManage={canManage} />;
    }
    case "pnl": {
      // OGS-406: sub-tab Khóa kỳ — checklist, xin mở lại (finance.manage) / CEO duyệt; loader tự kiểm quyền + tính nút theo người xem.
      if (loc.sub === "locks") return <PeriodLocksTab view={await loadPeriodCloseView(now)} locale={locale} />;
      const view = await loadPnlView(parsePnlPeriod(params.period, now), parsePnlFilters(params));
      return <PnlTab view={view} locale={locale} nowIso={now.toISOString()} inFrame />;
    }
    case "files": {
      // OGS-302: loader tự kiểm quyền lại — không phải CEO / vai gộp → null, không đọc dòng nào. OGS-396: bản FIN Studio V4.
      const data = await loadFinWorkingFiles(session);
      if (!data) forbidden();
      return <FinWorkingFilesTab data={data} />;
    }
    default:
      return <FinanceUnderConstruction />;
  }
}
