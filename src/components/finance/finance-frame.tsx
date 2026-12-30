"use client";

import { useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { DateRangePicker } from "@/components/ui/date-range-picker";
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
import { Plus } from "lucide-react";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { FinanceExportMenu } from "@/components/finance/finance-export-menu";
import { InvoiceImportButton } from "@/components/finance/invoice-import-dialog";
import { BankImportButton } from "@/components/finance/bank-import-dialog";
import { BankSheetExportButton, BankSheetImportButton } from "@/components/finance/bank-sheet-dialog";
import { COMPANY_START_MONTH } from "@/lib/company-start";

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
  /** OGS-395: nút "Nhập từ Sheet" + "Xuất Excel (FO)" (file FO sheet 05 + 06) — tab Giao dịch NH / Đối soát, quyền riêng finance.bank.sheet. */
  bankSheet?: boolean;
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
  children: ReactNode;
}) {
  const t = useTranslations("components.finance.frame");
  const tTab = useTranslations("common.financeTab");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, startTransition] = useTransition();
  const statusLabel = useStatusLabel();

  const go = (changes: Record<string, string | null>) =>
    startTransition(() => router.push(`${pathname}?${withFilterParam(search.toString(), changes)}`, { scroll: false }));

  const showBar = fields.scope || fields.status !== null || fields.dates;
  // OGS-202: tab Bank Reconciliation gọi ô Status là "Line Status" (đúng tên cột của bảng MAT).
  const statusFieldLabel = fields.status === "line" ? t("lineStatus") : t("trangThai");
  const dirty =
    !!(filters.client || filters.brand || filters.status) || (fields.dates && (filters.from !== defaults.from || filters.to !== defaults.to));
  const allOpt = { value: "", label: t("tatCa") };
  const noneOpt = { value: FIN_NONE, label: t("khongGan") };
  const thisMonth = monthOfYmd(defaults.to);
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
          dưới (tự xuống dòng trong chính hàng nút, không tràn ngang). Từ lg giữ bố cục cũ: lọc + nút chung 1 hàng tự xuống dòng. */}
      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
        {showBar && (
          <div
            role="group"
            aria-label={t("boLocChung")}
            className="grid min-w-0 grid-cols-2 items-center gap-2 lg:flex lg:flex-1 lg:flex-wrap"
          >
            {fields.scope && options && (
              <>
                <CustomSelect
                  variant="filter"
                  label={t("client")}
                  allValue=""
                  value={filters.client ?? ""}
                  onChange={(v) => go({ client: v || null })}
                  fullWidth="belowLg"
                  options={[allOpt, noneOpt, ...options.clients]}
                  aria-label={t("client")}
                />
                <CustomSelect
                  variant="filter"
                  label={t("brand")}
                  allValue=""
                  value={filters.brand ?? ""}
                  onChange={(v) => go({ brand: v || null })}
                  fullWidth="belowLg"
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
                fullWidth="belowLg"
                options={[
                  // OGS-240: lọc Trạng thái HĐ đứng đầu là "Tất cả trạng thái" (Mockup V6.3).
                  fields.status === "contract" ? { value: "", label: t("tatCaTrangThai") } : allOpt,
                  ...statusValues(fields.status).map((v) => ({ value: v, label: statusLabel(fields.status!, v) })),
                ]}
                aria-label={statusFieldLabel}
              />
            )}
            {fields.dates && (
              <div className="col-span-2 flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 whitespace-nowrap text-[12px] font-medium text-slate-500">{t("tuDen")}</span>
                <DateRangePicker
                  key={`${filters.from}:${filters.to}`}
                  from={filters.from}
                  to={filters.to}
                  label={t("tuDen")}
                  active={!isRange(defaults)}
                  onApply={(from, to) => go({ from, to })}
                  shortcuts={[
                    { label: t("thangNay"), active: isRange(monthBounds(thisMonth)), onPick: () => go({ from: null, to: null }) },
                    // OGS-286: tháng trước rơi trước 01/2026 → bỏ mốc chọn nhanh này.
                    ...(lastMonth >= COMPANY_START_MONTH
                      ? [{ label: t("thangTruoc"), active: isRange(monthBounds(lastMonth)), onPick: () => go(monthBounds(lastMonth)) }]
                      : []),
                  ]}
                />
              </div>
            )}
            {dirty && (
              <button
                type="button"
                onClick={() => go({ client: null, brand: null, status: null, from: null, to: null })}
                className="justify-self-start whitespace-nowrap text-[12px] font-medium text-os-accent hover:underline"
              >
                {t("xoaBoLoc")}
              </button>
            )}
          </div>
        )}
        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:ml-auto">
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
          {actions.bankSheet && (
            <>
              <BankSheetImportButton />
              <BankSheetExportButton thisMonth={thisMonth} />
            </>
          )}
          <FinanceExportMenu query={withFilterParam(search.toString(), { tab: activeTab, sub: activeSub })} />
        </div>
      </div>
      {pending ? <ScreenLoading variant="table" rows={8} label={t("dangTai")} /> : children}
    </div>
  );
}

/** Tên trạng thái theo loại (song ngữ — dùng lại khoá dịch sẵn có của từng màn). */
function useStatusLabel(): (kind: FinStatusKind, value: string) => string {
  const tTask = useTranslations("common.workStatusHrFin");
  const tPay = useTranslations("common.paymentStatus");
  const tContract = useTranslations("common.finContractStatus");
  const tAnnex = useTranslations("components.finance.annexes");
  const tRecon = useTranslations("components.finance.recon");
  const t = useTranslations("components.finance.frame");
  return (kind, value) => {
    switch (kind) {
      case "task":
        return tTask(value);
      case "invoice":
        return tPay(value);
      case "contract":
        return tContract(value);
      case "annex":
        return tAnnex(`status.${value}`);
      case "expense":
        return value === "PAID" ? t("daTra") : t("chuaTra");
      case "line":
        return tRecon(`lineStatus.${value}`);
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
