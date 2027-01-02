"use client";

import { useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { OS_TAB_BAR_CLASS, OsTabs, osTabClass, type OsTab } from "@/components/os/os-ui";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { ScreenLoading } from "@/components/screen-state";
import {
  FIN_NONE,
  monthBounds,
  monthOfYmd,
  monthsEndingAt,
  statusValues,
  withFilterParam,
  type FilterFields,
  type FinanceFilters,
  type FinStatusKind,
} from "@/lib/finance/finance-filter-model";
import { cn } from "@/lib/utils";
import { Download, History, Plus } from "lucide-react";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { FinanceExportMenu } from "@/components/finance/finance-export-menu";
import { InvoiceImportButton } from "@/components/finance/invoice-import-dialog";
import { ExpenseImportButton, FoBatchApproveButton } from "@/components/finance/expense-import-dialog";
import { BankImportButton } from "@/components/finance/bank-import-dialog";
import { BankSheetExportButton, BankSheetImportButton } from "@/components/finance/bank-sheet-dialog";
import { COMPANY_START_MONTH } from "@/lib/company-start";
import { BTN_GHOST } from "@/components/finance/finance-ui";
import { BANK_MATCH_VALUES, REVENUE_STATUS_VALUES, type BankMatchCode } from "@/lib/finance/revenue-tab-model";
import { fullYearOf, isYearPeriod, yearBounds, yearPeriodOptions } from "@/lib/finance/finance-year-period";

/**
 * OGS-404: 2 ô riêng của tab Ngân hàng & Đối soát — Kỳ (1 tháng, ghi bằng From–To đầu / cuối tháng; OGS-434: hoặc "Cả năm YYYY", ghi From–To
 * = 01/01 – 31/12) + Tài khoản (?account=).
 */
export interface BankFrameFilters {
  /** Kỳ đang chọn "YYYY-MM" hoặc năm "YYYY". */
  period: string;
  /** Lựa chọn tháng của ô Kỳ (mới trước). */
  periods: readonly string[];
  /** OGS-434: lựa chọn "Cả năm YYYY" (2026 → năm hiện tại, mới trước). */
  years: readonly string[];
  /** null = Tất cả. */
  account: string | null;
  accounts: readonly string[];
}

/** OGS-405: ô riêng của tab Phải thu & Phải trả — Ngày báo cáo (?asof=, mặc định hôm nay) + NCC (?vendor=, chỉ sub-tab AP). */
export interface ArApFrameFilters {
  /** "YYYY-MM-DD". */
  asOf: string;
  today: string;
  /** null = Tất cả NCC. */
  vendor: string | null;
  /** Lựa chọn ô NCC; null = ẩn ô (sub-tab AR). Giá trị "none" = khoản không có NCC. */
  vendors: readonly { value: string; label: string }[] | null;
}

// Khung /finance V6.3 (OGS-201, màn W09): 9 tab → mục con (nếu có) → bộ lọc chung Client · Brand · Status · From–To (lưu trên URL) → nội
// dung tab (máy chủ dựng). Đổi bộ lọc = đổi URL trong transition → nội dung hiện khung xương tới khi máy chủ trả số mới. Ô không áp cho tab
// đang mở thì ẩn (filterFieldsOf). Tab "Đang xây dựng" không có thanh lọc.

export interface FinanceSubLink {
  key: string;
  label: string;
  href: string;
}

/** OGS-203: nút đầu trang — Nhập Thu / Nhập Chi (null = không có finance.manage → ẩn). Xuất Excel luôn hiện (trang đã cần finance.view). */
export interface FinanceFrameActions {
  newInvoiceHref: string | null;
  newExpenseHref: string | null;
  /** OGS-249: nút "Nhập Excel" (file sheet 03) cạnh Xuất Excel — chỉ ở Doanh thu & Hóa đơn > Hóa đơn, người được Nhập Thu. */
  importInvoices?: boolean;
  /** OGS-250: nút "Nhập sao kê Excel" (file theo cột sheet 05) — chỉ ở tab Giao dịch ngân hàng, người có finance.manage. */
  importBank?: boolean;
  /** OGS-432: nút "Nhập khoản chi" (file FO sheet 04) — tab Chi phí & Thanh toán › Khoản chi, người có finance.manage. */
  importExpenses?: boolean;
  /** OGS-432: nút "Duyệt các khoản FO đã Approved" — tab Chi phí & Thanh toán › Khoản chi, chỉ người có quyền duyệt CEO. */
  approveFoBatch?: boolean;
  /** OGS-395: nút "Nhập từ Sheet" + "Xuất Excel (FO)" (file FO sheet 05 + 06) — tab Ngân hàng & Đối soát (OGS-404), quyền riêng finance.bank.sheet. */
  bankSheet?: boolean;
  /** OGS-402: nút "Xuất CSV" (bảng đang xem, cùng bộ lọc + quyền với Xuất Excel) — tab Doanh thu & Hóa đơn > Hóa đơn; OGS-403: + Chi phí & Thanh toán > Khoản chi; OGS-404: + Ngân hàng & Đối soát. */
  exportCsv?: boolean;
  /** OGS-438: nút "Nhật ký xoá" (trang /finance/deleted-log) — chỉ CEO (máy chủ kiểm canViewFinDeleteLog; trang + action kiểm lại). */
  deletedLog?: boolean;
}

export function FinanceFrame({
  actions,
  tabs,
  activeTab,
  subtabs,
  activeSub,
  fields,
  filters,
  defaults,
  options,
  bankMatch,
  bankFilters,
  arapFilters,
  children,
}: {
  actions: FinanceFrameActions;
  tabs: readonly OsTab[];
  activeTab: string;
  subtabs: readonly FinanceSubLink[];
  activeSub: string | null;
  fields: FilterFields;
  filters: FinanceFilters;
  /** From–To mặc định (tháng hiện tại). */
  defaults: { from: string; to: string };
  /** Lựa chọn Client / Brand — null khi tab không lọc theo Client / Brand. */
  options: { clients: { value: string; label: string }[]; brands: { value: string; label: string }[] } | null;
  /** OGS-402: lọc phụ Khớp NH (?match=) — chỉ tab Doanh thu & Hóa đơn > Hóa đơn; undefined = ẩn ô. */
  bankMatch?: BankMatchCode | null;
  /** OGS-404: ô Kỳ + Tài khoản của tab Ngân hàng & Đối soát; undefined = ẩn. */
  bankFilters?: BankFrameFilters;
  /** OGS-405: ô Ngày báo cáo + NCC của tab Phải thu & Phải trả; undefined = ẩn. */
  arapFilters?: ArApFrameFilters;
  children: ReactNode;
}) {
  const t = useTranslations("components.finance.frame");
  const tV4 = useTranslations("components.finance.revenueV4");
  const tExpense = useTranslations("components.finance.expenseV4");
  const tTab = useTranslations("common.financeTab");
  const tBank = useTranslations("components.finance.bankV4");
  const tArap = useTranslations("components.finance.arapV4");
  const tDeleteLog = useTranslations("components.finance.deleteLog");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, startTransition] = useTransition();
  const statusLabel = useStatusLabel(activeSub);

  const go = (changes: Record<string, string | null>) =>
    startTransition(() => router.push(`${pathname}?${withFilterParam(search.toString(), changes)}`, { scroll: false }));

  const showBar = fields.scope || fields.status !== null || fields.dates || !!bankFilters || !!arapFilters;
  // OGS-202: tab Bank Reconciliation gọi ô Status là "Line Status" (đúng tên cột của bảng MAT).
  const statusFieldLabel = fields.status === "line" ? t("lineStatus") : t("trangThai");
  const dirty =
    !!(filters.client || filters.brand || filters.status || bankMatch || bankFilters?.account || arapFilters?.vendor) ||
    (!!arapFilters && (arapFilters.asOf !== arapFilters.today || !!search.get("q")?.trim())) ||
    (fields.dates && (filters.from !== defaults.from || filters.to !== defaults.to)) ||
    (!!bankFilters && bankFilters.period !== monthOfYmd(defaults.from));
  // OGS-402: tab Doanh thu & Hóa đơn > Hóa đơn lọc kỳ theo ngày ghi nhận doanh thu (thiếu thì ngày hóa đơn).
  // OGS-403: tab Chi phí & Thanh toán > Khoản chi lọc kỳ theo ngày chi (Expense Date).
  const datesLabel = activeTab === "revenue" && activeSub === "invoices" ? tV4("ky") : activeTab === "expense" && activeSub === "expenses" ? tExpense("ky") : t("tuDen");
  const exportQuery = withFilterParam(search.toString(), { tab: activeTab, sub: activeSub });
  const allOpt = { value: "", label: t("tatCa") };
  const noneOpt = { value: FIN_NONE, label: t("khongGan") };
  const thisMonth = monthOfYmd(defaults.to);
  const periodLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
  const lastMonth = monthsEndingAt(thisMonth, 2)[0];
  const isRange = (r: { from: string; to: string }) => filters.from === r.from && filters.to === r.to;

  return (
    <div className="min-w-0">
      <OsTabs tabs={tabs} active={activeTab} ariaLabel={t("thanhTab")} />
      {subtabs.length > 0 && (
        <ScrollTabsNav ariaLabel={t("mucCon", { tab: tTab(activeTab) })} activeKey={activeSub} className={cn(OS_TAB_BAR_CLASS, "mb-3")}>
          {subtabs.map((s) => (
            <Link key={s.key} href={s.href} aria-current={s.key === activeSub ? "page" : undefined} className={cn(osTabClass(s.key === activeSub), "text-[13px]")}>
              {s.label}
            </Link>
          ))}
        </ScrollTabsNav>
      )}
      {/* OGS-255: dưới lg (điện thoại / máy tính bảng) bộ lọc là lưới 2 cột thẳng hàng, ô Ngày chiếm cả hàng, hàng nút tách riêng bên
          dưới (tự xuống dòng trong chính hàng nút, không tràn ngang). OGS-440: từ lg cũng tách 2 hàng — hàng ô lọc (+ "Xóa bộ lọc") ở trên,
          tự xuống dòng khi thiếu chỗ; hàng nút ở dưới căn phải, tự xuống dòng — nút không còn ép nhóm ô lọc co lại (trước: flex-1 co về 0). */}
      <div className="mb-3 flex flex-col gap-2">
        {showBar && (
          <div
            role="group"
            aria-label={t("boLocChung")}
            data-fin-filter-row=""
            className="grid min-w-0 grid-cols-2 items-center gap-2 lg:flex lg:flex-wrap"
          >
            {bankFilters && (
              <>
                <CustomSelect
                  variant="filter"
                  // Kỳ luôn có giá trị: tháng hiện tại (mặc định, không tô) vẫn ghi rõ tháng trên nút.
                  label={bankFilters.period === thisMonth ? tBank("filter.periodValue", { period: periodLabel(thisMonth) }) : tBank("filter.period")}
                  allValue={thisMonth}
                  value={bankFilters.period}
                  onChange={(v) => go(isYearPeriod(v) ? yearBounds(v) : v === thisMonth ? { from: null, to: null } : monthBounds(v))}
                  fullWidth="belowLg" keepLabel
                  options={[
                    // OGS-434: "Cả năm YYYY" đứng đầu, rồi các tháng.
                    ...bankFilters.years.map((y) => ({ value: y, label: t("caNam", { year: y }) })),
                    ...bankFilters.periods.map((m) => ({ value: m, label: periodLabel(m) })),
                  ]}
                  aria-label={tBank("filter.period")}
                />
                <CustomSelect
                  variant="filter"
                  label={tBank("filter.account")}
                  allValue=""
                  value={bankFilters.account ?? ""}
                  onChange={(v) => go({ account: v || null })}
                  fullWidth="belowLg" keepLabel
                  options={[{ value: "", label: tBank("filter.allAccounts") }, ...bankFilters.accounts.map((a) => ({ value: a, label: a }))]}
                  aria-label={tBank("filter.account")}
                />
              </>
            )}
            {arapFilters && (
              <div className="col-span-2 flex min-w-0 items-center gap-1.5 lg:col-span-1">
                <label htmlFor="fin-arap-asof" className="shrink-0 whitespace-nowrap text-[12px] font-medium text-slate-500">
                  {tArap("filter.asOf")}
                </label>
                <DmyDatePicker
                  id="fin-arap-asof"
                  value={arapFilters.asOf}
                  onChange={(v) => go({ asof: v && v !== arapFilters.today ? v : null })}
                  placeholder={tArap("filter.asOfPlaceholder")}
                  clearLabel={tArap("filter.asOfClear")}
                  className="w-[150px] [&>button]:h-8 [&>button]:text-[12px]"
                />
              </div>
            )}
            {fields.scope && options && (
              <>
                <CustomSelect
                  variant="filter"
                  label={t("client")}
                  allValue=""
                  value={filters.client ?? ""}
                  onChange={(v) => go({ client: v || null })}
                  fullWidth="belowLg" keepLabel
                  options={[allOpt, noneOpt, ...options.clients]}
                  aria-label={t("client")}
                />
                <CustomSelect
                  variant="filter"
                  label={t("brand")}
                  allValue=""
                  value={filters.brand ?? ""}
                  onChange={(v) => go({ brand: v || null })}
                  fullWidth="belowLg" keepLabel
                  options={[allOpt, noneOpt, ...options.brands]}
                  aria-label={t("brand")}
                />
              </>
            )}
            {fields.status && (
              <CustomSelect
                variant="filter"
                label={statusFieldLabel}
                allValue=""
                value={filters.status ?? ""}
                onChange={(v) => go({ status: v || null })}
                fullWidth="belowLg" keepLabel
                options={[
                  // OGS-240: lọc Trạng thái HĐ đứng đầu là "Tất cả trạng thái" (Mockup V6.3).
                  fields.status === "contract" ? { value: "", label: t("tatCaTrangThai") } : allOpt,
                  // OGS-402: Hóa đơn — Chưa thu · Thu một phần · Đã thu đủ · Quá hạn (đúng Payment Status sheet 03).
                  ...(fields.status === "invoice" ? REVENUE_STATUS_VALUES : statusValues(fields.status)).map((v) => ({ value: v, label: statusLabel(fields.status!, v) })),
                ]}
                aria-label={statusFieldLabel}
              />
            )}
            {arapFilters?.vendors && (
              <CustomSelect
                variant="filter"
                label={tArap("filter.vendor")}
                allValue=""
                value={arapFilters.vendor ?? ""}
                onChange={(v) => go({ vendor: v || null })}
                fullWidth="belowLg" keepLabel
                options={[
                  { value: "", label: tArap("filter.allVendors") },
                  ...arapFilters.vendors.map((o) => ({ value: o.value, label: o.value === FIN_NONE ? tArap("filter.noVendor") : o.label })),
                ]}
                aria-label={tArap("filter.vendor")}
              />
            )}
            {bankMatch !== undefined && (
              <CustomSelect
                variant="filter"
                label={tV4("match.label")}
                allValue=""
                value={bankMatch ?? ""}
                onChange={(v) => go({ match: v || null })}
                fullWidth="belowLg" keepLabel
                options={[allOpt, ...BANK_MATCH_VALUES.map((v) => ({ value: v, label: tV4(`match.${v}`) }))]}
                aria-label={tV4("match.label")}
              />
            )}
            {fields.dates && fields.month && <PeriodMonthSelect filters={filters} thisMonth={thisMonth} onPick={(r) => go(r)} />}
            {fields.dates && !fields.month && (
              <div className="col-span-2 flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 whitespace-nowrap text-[12px] font-medium text-slate-500">{datesLabel}</span>
                <DateRangePicker
                  key={`${filters.from}:${filters.to}`}
                  from={filters.from}
                  to={filters.to}
                  label={datesLabel}
                  active={!isRange(defaults)}
                  onApply={(from, to) => go({ from, to })}
                  shortcuts={[
                    { label: t("thangNay"), active: isRange(monthBounds(thisMonth)), onPick: () => go({ from: null, to: null }) },
                    // OGS-286: tháng trước rơi trước 01/2026 → bỏ mốc chọn nhanh này.
                    ...(lastMonth >= COMPANY_START_MONTH
                      ? [{ label: t("thangTruoc"), active: isRange(monthBounds(lastMonth)), onPick: () => go(monthBounds(lastMonth)) }]
                      : []),
                    // OGS-434: "Cả năm YYYY" từ 2026 tới năm hiện tại (mới trước) — ghi From–To = 01/01 – 31/12.
                    ...yearPeriodOptions(thisMonth).map((y) => ({ label: t("caNam", { year: y }), active: isRange(yearBounds(y)), onPick: () => go(yearBounds(y)) })),
                  ]}
                />
              </div>
            )}
            {dirty && (
              <button
                type="button"
                onClick={() => go({ client: null, brand: null, status: null, match: null, account: null, from: null, to: null, asof: null, vendor: null, q: null })}
                className="justify-self-start whitespace-nowrap text-[12px] font-medium text-os-accent hover:underline"
              >
                {t("xoaBoLoc")}
              </button>
            )}
          </div>
        )}
        <div data-fin-action-row="" className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
          {actions.newInvoiceHref && (
            <Link href={actions.newInvoiceHref} scroll={false} className={OS_ACTION_CLASS}>
              <Plus size={12} aria-hidden /> {t("nhapThu")}
            </Link>
          )}
          {actions.newExpenseHref && (
            <Link href={actions.newExpenseHref} scroll={false} className={OS_ACTION_CLASS}>
              <Plus size={12} aria-hidden /> {t("nhapChi")}
            </Link>
          )}
          {actions.importInvoices && <InvoiceImportButton />}
          {actions.importBank && <BankImportButton />}
          {actions.importExpenses && <ExpenseImportButton />}
          {actions.approveFoBatch && <FoBatchApproveButton />}
          {actions.bankSheet && (
            <>
              <BankSheetImportButton />
              <BankSheetExportButton thisMonth={thisMonth} />
            </>
          )}
          <FinanceExportMenu query={exportQuery} />
          {actions.deletedLog && (
            <Link href="/finance/deleted-log" data-fin-deleted-log-link className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
              <History size={13} aria-hidden /> {tDeleteLog("nut")}
            </Link>
          )}
          {actions.exportCsv && (
            <a href={`/api/finance/export?purpose=view&format=csv&${exportQuery}`} download className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}>
              <Download size={13} aria-hidden /> {tV4("xuatCsv")}
            </a>
          )}
        </div>
      </div>
      {pending ? <ScreenLoading variant="table" rows={8} label={t("dangTai")} /> : children}
    </div>
  );
}

/**
 * OGS-401: ô "Kỳ báo cáo" của Tổng quan — chọn 1 tháng (01/2026 → tháng hiện tại, mới trước), ghi xuống From–To = đầu / cuối tháng (tháng
 * hiện tại → bỏ khỏi URL như mặc định). Link từ tab khác mang khoảng không trọn 1 tháng → thêm 1 lựa chọn "Từ … đến …" đang chọn.
 * OGS-434: thêm "Cả năm YYYY" (2026 → năm hiện tại, đứng đầu) — ghi From–To = 01/01 – 31/12; đang xem trọn năm thì ô hiện "Cả năm 2026".
 */
function PeriodMonthSelect({
  filters,
  thisMonth,
  onPick,
}: {
  filters: Pick<FinanceFilters, "from" | "to">;
  thisMonth: string;
  onPick: (range: { from: string | null; to: string | null }) => void;
}) {
  const t = useTranslations("components.finance.frame");
  const fromMonth = monthOfYmd(filters.from);
  const single = fromMonth === monthOfYmd(filters.to) && filters.from === monthBounds(fromMonth).from && filters.to === monthBounds(fromMonth).to;
  const year = fullYearOf(filters.from, filters.to);
  const years = yearPeriodOptions(thisMonth, year);
  const count = Math.max(1, (Number(thisMonth.slice(0, 4)) - Number(COMPANY_START_MONTH.slice(0, 4))) * 12 + Number(thisMonth.slice(5, 7)) - Number(COMPANY_START_MONTH.slice(5, 7)) + 1);
  const months = monthsEndingAt(thisMonth, count).reverse();
  const value = year ?? (single ? fromMonth : "range");
  const label = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
  const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const options = [
    ...(single || year ? [] : [{ value: "range", label: t("tuNgayDenNgay", { from: dmy(filters.from), to: dmy(filters.to) }) }]),
    ...years.map((y) => ({ value: y, label: t("caNam", { year: y }) })),
    ...(single && !months.includes(fromMonth) ? [{ value: fromMonth, label: label(fromMonth) }] : []),
    ...months.map((m) => ({ value: m, label: label(m) })),
  ];
  return (
    <CustomSelect
      variant="filter"
      label={t("kyBaoCao")}
      allValue={thisMonth}
      value={value}
      onChange={(v) => {
        if (v === "range") return;
        onPick(isYearPeriod(v) ? yearBounds(v) : v === thisMonth ? { from: null, to: null } : monthBounds(v));
      }}
      fullWidth="belowLg" keepLabel
      options={options}
      aria-label={t("kyBaoCao")}
    />
  );
}

/** Tên trạng thái theo loại (song ngữ — dùng lại khoá dịch sẵn có của từng màn). `sub` = mục con đang mở (Tab 6: AR "Thu" / AP "Trả"). */
function useStatusLabel(sub: string | null): (kind: FinStatusKind, value: string) => string {
  const tTask = useTranslations("common.workStatusHrFin");
  const tRevenue = useTranslations("components.finance.revenueV4.status");
  const tContract = useTranslations("common.finContractStatus");
  const tAnnex = useTranslations("components.finance.annexes");
  const tRecon = useTranslations("components.finance.recon");
  const tBank = useTranslations("components.finance.bankV4.status");
  const tExpense = useTranslations("components.finance.expenseV4.status");
  const tArap = useTranslations("components.finance.arapV4");
  return (kind, value) => {
    switch (kind) {
      case "task":
        return tTask(value);
      case "invoice":
        // OGS-402: chữ của Payment Status sheet 03 (Đã thu đủ…).
        return tRevenue(value);
      case "contract":
        return tContract(value);
      case "annex":
        return tAnnex(`status.${value}`);
      case "expense":
        // OGS-403: Status tự tính của khoản chi (Chờ duyệt… Chưa thanh toán).
        return tExpense(value);
      case "line":
        return tRecon(`lineStatus.${value}`);
      case "bank":
        return tBank(value);
      case "arap":
        // OGS-405: 4 cảnh báo của Tab 6 — "Thu một phần" (AR) / "Trả một phần" (AP).
        return tArap(sub === "ap" ? `alertAp.${value}` : `alertAr.${value}`);
    }
  };
}

/** Tab "Đang xây dựng" (Financial Model 2027): chỉ 1 dòng chữ. */
export function FinanceUnderConstruction() {
  const t = useTranslations("components.finance.frame");
  return (
    <p data-screen-state="under-construction" className="rounded-xl border border-os-line bg-os-surface px-5 py-6 text-[14px] text-os-muted">
      {t("dangXayDung")}
    </p>
  );
}
