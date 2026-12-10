"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Filter, TriangleAlert } from "lucide-react";
import { BizLanguageSwitch } from "@/components/ceo/biz-locale";
import { CustomSelect } from "@/components/custom-select";
import { OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { ScreenLoading } from "@/components/screen-state";
import { BTN_GHOST } from "@/components/finance/finance-ui";
import { formatYmd } from "@/lib/finance/finance-format";
import { finMessages, fmt, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";
import {
  EMPTY_FILTERS,
  PNL_CHANNELS,
  formatCell,
  hasAnyFilter,
  hasContractFilter,
  parsePeriodKey,
  periodChoices,
  periodKeyOfKind,
  periodLabel,
  pnlQuery,
  rowLabel,
  type PeriodKind,
  type PnlCheckLine,
  type PnlFilters,
  type PnlRow,
  type PnlView,
  type UnclassifiedExpense,
  type UnclassifiedInvoice,
} from "@/lib/finance/pnl-model";
import { cn } from "@/lib/utils";

// Tab "Doanh thu / Chi phí / Lợi nhuận" (OGS-85 mục 7). Kỳ + bộ lọc nằm trên URL (?tab=pnl&period=…) — đổi thì tải lại số từ máy chủ
// (khung chờ trong lúc tải). Bảng: cột tên dòng cố định, cuộn ngang trên điện thoại; bộ lọc gom vào nút "Bộ lọc" trên điện thoại.
// Xuất CSV / Excel = link tới /api/finance/pnl-export (máy chủ tự kiểm quyền). Chữ VI / EN theo cookie ogs_locale.

const KINDS: PeriodKind[] = ["month", "quarter", "year"];
const STRONG_ROWS = new Set(["GROSS", "PROFIT"]);

export function PnlTab({ view, locale, nowIso }: { view: PnlView; locale: FinLocale; nowIso: string }) {
  const t = finMessages(locale);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const period = parsePeriodKey(view.periodKey)!;
  const filters = view.filters;
  const filtered = hasAnyFilter(filters);
  const filterCount = Object.values(filters).filter(Boolean).length;

  const go = (periodKey: string, next: PnlFilters) =>
    startTransition(() => router.push(`/finance?${pnlQuery(periodKey, next, { tab: "pnl" })}`, { scroll: false }));
  const setFilter = (key: keyof PnlFilters, value: string) => go(view.periodKey, { ...filters, [key]: value || null });

  const periodOptions = periodChoices(period.kind, new Date(nowIso), view.periodKey).map((k) => ({ value: k, label: periodLabel(k, locale, t) }));
  const exportHref = (format: "csv" | "xlsx") => `/api/finance/pnl-export?${pnlQuery(view.periodKey, filters, { format })}`;
  const allOpt = { value: "", label: t.filters.all };

  return (
    <div className="min-w-0">
      <SectionCard
        title={t.title}
        subtitle={t.subtitle}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <BizLanguageSwitch locale={locale} label={t.language} />
            <a href={exportHref("csv")} download className={BTN_GHOST} aria-label={t.export.csv}>
              <Download size={12} aria-hidden /> CSV
            </a>
            <a href={exportHref("xlsx")} download className={BTN_GHOST} aria-label={t.export.xlsx}>
              <Download size={12} aria-hidden /> Excel
            </a>
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="w-28">
            <CustomSelect
              size="sm"
              value={period.kind}
              onChange={(v) => go(periodKeyOfKind(v as PeriodKind, period), filters)}
              options={KINDS.map((k) => ({ value: k, label: t.periodKind[k] }))}
              aria-label={t.periodKindLabel}
            />
          </div>
          <div className="w-36">
            <CustomSelect size="sm" value={view.periodKey} onChange={(v) => go(v, filters)} options={periodOptions} aria-label={t.periodLabel} />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
            className={cn(BTN_GHOST, "sm:hidden", filterCount > 0 && "border-[#377301] text-[#1E3A2B]")}
          >
            <Filter size={12} aria-hidden /> {t.filters.button}
            {filterCount > 0 && ` · ${filterCount}`}
          </button>
        </div>
        <div className={cn("mb-3 flex-wrap items-center gap-2", filtersOpen ? "flex" : "hidden sm:flex")}>
          <CustomSelect
            variant="filter"
            label={t.filters.customer}
            allValue=""
            value={filters.customerId ?? ""}
            onChange={(v) => setFilter("customerId", v)}
            options={[allOpt, ...view.options.customers]}
            aria-label={t.filters.customer}
          />
          <CustomSelect
            variant="filter"
            label={t.filters.project}
            allValue=""
            value={filters.projectId ?? ""}
            onChange={(v) => setFilter("projectId", v)}
            options={[allOpt, ...view.options.projects]}
            aria-label={t.filters.project}
          />
          <CustomSelect
            variant="filter"
            label={t.filters.service}
            allValue=""
            value={filters.serviceId ?? ""}
            onChange={(v) => setFilter("serviceId", v)}
            options={[allOpt, ...view.options.services]}
            aria-label={t.filters.service}
          />
          <CustomSelect
            variant="filter"
            label={t.filters.channel}
            allValue=""
            value={filters.channel ?? ""}
            onChange={(v) => setFilter("channel", v)}
            options={[allOpt, ...PNL_CHANNELS.map((c) => ({ value: c, label: t.channel[c] }))]}
            aria-label={t.filters.channel}
          />
          <CustomSelect
            variant="filter"
            label={t.filters.cc}
            allValue=""
            value={filters.cc ?? ""}
            onChange={(v) => setFilter("cc", v)}
            options={[allOpt, ...view.options.costCenters]}
            aria-label={t.filters.cc}
          />
          {filtered && (
            <button type="button" onClick={() => go(view.periodKey, EMPTY_FILTERS)} className="text-[12px] font-medium text-[#377301] hover:underline">
              {t.filters.clear}
            </button>
          )}
        </div>
        {hasContractFilter(filters) && <Note>{t.filters.planNote}</Note>}
        {filters.cc && <Note>{t.filters.ccNote}</Note>}

        {pending ? (
          <ScreenLoading variant="table" rows={10} label={t.loading} />
        ) : (
          <>
            {view.report.empty && (
              <p role="status" className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-800">
                {t.noData}
              </p>
            )}
            <PnlTable rows={view.report.rows} locale={locale} t={t} />
          </>
        )}
      </SectionCard>

      {!pending && (
        <>
          <CheckCard view={view} locale={locale} t={t} />
          <UnclassifiedCard view={view} locale={locale} t={t} />
        </>
      )}
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mb-2 rounded-md bg-sky-50 px-3 py-2 text-[12px] text-sky-800">{children}</p>;
}

/** Bảng KH / TT / Chênh lệch / % đạt — cột tên dòng dính bên trái khi cuộn ngang. */
function PnlTable({ rows, locale, t }: { rows: PnlRow[]; locale: FinLocale; t: FinMessages }) {
  const th = "px-3 py-2 text-right text-[11px] font-semibold text-slate-600 whitespace-nowrap";
  return (
    <div className="overflow-x-auto rounded-lg border border-[#E5EAE6] scrollbar-thin">
      <table className="w-full min-w-[600px] border-collapse text-[12px]">
        <thead className="bg-[#F3F6F4]">
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-[150px] bg-[#F3F6F4] px-3 py-2 text-left text-[11px] font-semibold text-slate-600 sm:w-[260px]">
              {t.cols.line}
            </th>
            <th scope="col" className={th}>
              {t.cols.plan}
            </th>
            <th scope="col" className={th}>
              {t.cols.actual}
            </th>
            <th scope="col" className={th}>
              {t.cols.diff}
            </th>
            <th scope="col" className={th}>
              {t.cols.pct}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const strong = STRONG_ROWS.has(r.key);
            const diffTone =
              r.diff.t === "num" && r.diff.v !== 0 ? ((r.cost ? r.diff.v < 0 : r.diff.v > 0) ? "text-[#2F7A1F]" : "text-red-600") : "text-slate-800";
            const td = "px-3 py-2 text-right tabular-nums whitespace-nowrap";
            return (
              <tr key={r.key} className={cn("border-t border-[#EEF2EF]", strong && "bg-[#F8FAF8]")}>
                <th
                  scope="row"
                  className={cn(
                    "sticky left-0 z-10 px-3 py-2 text-left align-top font-medium text-slate-800",
                    strong ? "bg-[#F8FAF8] font-bold text-[#1A2B20]" : "bg-white",
                    r.key.startsWith("CC:") && "pl-5 font-normal",
                  )}
                >
                  {rowLabel(r.key, t)}
                </th>
                <td className={cn(td, r.plan.t === "missing" ? "italic text-slate-400" : "text-slate-700")}>{formatCell(r.plan, r.unit, locale, t)}</td>
                <td className={cn(td, strong ? "font-bold text-[#1A2B20]" : "text-slate-900")}>{formatCell(r.actual, r.unit, locale, t)}</td>
                <td className={cn(td, diffTone)}>{formatCell(r.diff, r.unit, locale, t, { signed: true, points: r.unit === "percent" })}</td>
                <td className={cn(td, "text-slate-700")}>{formatCell(r.pct, "percent", locale, t)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CheckCard({ view, locale, t }: { view: PnlView; locale: FinLocale; t: FinMessages }) {
  const money = (v: number) => formatCell({ t: "num", v }, "money", locale, t);
  const line = (label: string, c: PnlCheckLine) => (
    <li className="flex flex-col gap-1 border-t border-[#EEF2EF] py-2 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-slate-800">{label}</p>
        <p className="text-[11px] tabular-nums text-slate-500">
          {t.check.report}: {money(c.report)} · {t.check.source}: {money(c.source)}
        </p>
      </div>
      {c.ok ? (
        <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#2F7A1F]">
          <CheckCircle2 size={14} aria-hidden /> {t.check.ok}
        </span>
      ) : (
        <span role="alert" className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-1 text-[12px] font-semibold text-red-600">
          <TriangleAlert size={14} aria-hidden /> {fmt(t.check.mismatch, { amount: money(c.diff) })}
        </span>
      )}
    </li>
  );
  return (
    <SectionCard title={t.check.title} subtitle={t.check.subtitle}>
      {view.check ? (
        <ul>
          {line(t.check.revenue, view.check.revenue)}
          {line(t.check.expense, view.check.expense)}
        </ul>
      ) : (
        <p className="text-[12px] text-slate-500">{t.check.filtered}</p>
      )}
    </SectionCard>
  );
}

function UnclassifiedCard({ view, locale, t }: { view: PnlView; locale: FinLocale; t: FinMessages }) {
  const u = t.unclassified;
  const money = (v: number) => <span className="tabular-nums">{formatCell({ t: "num", v }, "money", locale, t)}</span>;
  const none = <p className="py-3 text-[12px] text-slate-500">{u.none}</p>;
  const expenseCols: OsColumn<UnclassifiedExpense>[] = [
    { key: "code", header: u.code, mobile: "title", cell: (r) => <span className="font-semibold text-[#1E3A2B]">{r.code}</span> },
    { key: "date", header: u.date, cell: (r) => formatYmd(r.date) },
    { key: "amount", header: u.amount, className: "text-right", cell: (r) => money(r.amountExVat) },
  ];
  const invoiceCols: OsColumn<UnclassifiedInvoice>[] = [
    { key: "code", header: u.invoice, mobile: "title", cell: (r) => <span className="font-semibold text-[#1E3A2B]">{r.code}</span> },
    { key: "contract", header: u.contract, cell: (r) => r.contractCode },
    { key: "amount", header: u.amount, className: "text-right", cell: (r) => money(r.amountExVat) },
  ];
  const more = (shown: number, total: number) =>
    total > shown ? <p className="mt-1 text-[11px] text-slate-500">{fmt(u.more, { n: total - shown })}</p> : null;
  const { expenses, expenseCount, invoices, invoiceCount } = view.unclassified;
  return (
    <SectionCard title={u.title} subtitle={u.subtitle}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-slate-800">
            {u.expensesTitle} <StatusChip label={String(expenseCount)} tone={expenseCount ? "yellow" : "gray"} />
          </h3>
          <OsTable
            columns={expenseCols}
            rows={expenses}
            rowKey={(r) => r.id}
            openHref={(r) => `/finance?tab=expenses&edit=${encodeURIComponent(r.id)}`}
            openLabel={u.editExpense}
            mobileOpenLabel={u.editExpense}
            empty={none}
          />
          {more(expenses.length, expenseCount)}
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-slate-800">
            {u.invoicesTitle} <StatusChip label={String(invoiceCount)} tone={invoiceCount ? "yellow" : "gray"} />
          </h3>
          <OsTable
            columns={invoiceCols}
            rows={invoices}
            rowKey={(r) => r.id}
            openHref={(r) => `/finance/contracts/${encodeURIComponent(r.contractId)}`}
            openLabel={u.openContract}
            mobileOpenLabel={u.openContract}
            empty={none}
          />
          {more(invoices.length, invoiceCount)}
        </div>
      </div>
    </SectionCard>
  );
}
