"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Filter, TriangleAlert } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { ScreenLoading } from "@/components/screen-state";
import { BTN_GHOST } from "@/components/finance/finance-ui";
import { ChecklistLines } from "@/components/finance/period-locks-tab";
import { openItemsOf } from "@/lib/finance/period-close-model";
import { formatYmd } from "@/lib/finance/finance-format";
import { finMessages, fmt, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";
import {
  EMPTY_FILTERS,
  formatCell,
  hasAnyFilter,
  hasContractFilter,
  parsePeriodKey,
  periodChoices,
  periodKeyOfKind,
  periodLabel,
  PNL_STRONG_ROWS,
  pnlKpis,
  pnlLockState,
  pnlQuery,
  rowLabel,
  type PeriodKind,
  type PnlCell,
  type PnlCheckLine,
  type PnlFilters,
  type PnlRow,
  type PnlView,
  type UnclassifiedExpense,
  type UnclassifiedInvoice,
} from "@/lib/finance/pnl-model";
import { groupValueEm } from "@/lib/finance/kpi-fit-model";
import { KPI_FIT_GRID_CLASS, kpiValueFontSize, useKpiFit } from "@/components/finance/use-kpi-fit";
import { cn } from "@/lib/utils";

// Tab "Doanh thu / Chi phí / Lợi nhuận" (OGS-85 mục 7). Kỳ + bộ lọc nằm trên URL (?tab=pnl&period=…) — đổi thì tải lại số từ máy chủ
// (khung chờ trong lúc tải). Bảng: cột tên dòng cố định, cuộn ngang trên điện thoại; bộ lọc gom vào nút "Bộ lọc" trên điện thoại.
// Xuất CSV / Excel = link tới /api/finance/pnl-export (máy chủ tự kiểm quyền). Chữ VI / EN theo ngôn ngữ chung của người dùng.
// OGS-406 (FIN Studio V4, sub-tab Báo cáo — mockup 1/2): 4 thẻ KPI (Doanh thu thực tế · EBITDA · Lợi nhuận sau thuế · Kỳ báo cáo) → bảng
// đúng 7 cột × 12 dòng (dòng tổng in đậm) → Kiểm tổng | Cần kiểm trước khóa kỳ → Chưa phân loại. Tiền đủ chữ số VND căn phải, % kiểu VN
// (92,3%), Biên lãi gộp chênh lệch "đpt", thiếu số "N/A".

const KINDS: PeriodKind[] = ["month", "quarter", "year"];

/**
 * `inFrame` (OGS-201): tab P&L của khung 9 tab V6.3 — ô Client / Brand của bộ lọc chung thay ô Khách riêng (ẩn ô Khách); `keep` = tham số
 * của bộ lọc chung cần giữ khi đổi kỳ / bộ lọc trong tab (From–To).
 */
export function PnlTab({ view, locale, nowIso, inFrame, keep }: { view: PnlView; locale: FinLocale; nowIso: string; inFrame?: boolean; keep?: Record<string, string> }) {
  const t = finMessages(locale);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const period = parsePeriodKey(view.periodKey)!;
  const filters = view.filters;
  const filtered = hasAnyFilter(filters);
  const filterCount = Object.values(filters).filter(Boolean).length;

  const go = (periodKey: string, next: PnlFilters) =>
    startTransition(() => router.push(`/finance?${pnlQuery(periodKey, next, { tab: "pnl", ...keep })}`, { scroll: false }));
  const setFilter = (key: keyof PnlFilters, value: string) => go(view.periodKey, { ...filters, [key]: value || null });

  const periodOptions = periodChoices(period.kind, new Date(nowIso), view.periodKey).map((k) => ({ value: k, label: periodLabel(k, locale, t) }));
  const exportHref = (format: "csv" | "xlsx") => `/api/finance/pnl-export?${pnlQuery(view.periodKey, filters, { format })}`;
  const allOpt = { value: "", label: t.filters.all };

  return (
    <div className="min-w-0">
      {!pending && <PnlKpiCards view={view} locale={locale} t={t} />}
      <SectionCard
        title={t.title}
        subtitle={t.subtitle}
        action={
          <div className="flex flex-wrap items-center gap-2">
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
            className={cn(BTN_GHOST, "sm:hidden", filterCount > 0 && "border-os-accent text-os-ink")}
          >
            <Filter size={12} aria-hidden /> {t.filters.button}
            {filterCount > 0 && ` · ${filterCount}`}
          </button>
        </div>
        <div className={cn("mb-3 flex-wrap items-center gap-2", filtersOpen ? "flex" : "hidden sm:flex")}>
          {!inFrame && (
            <CustomSelect
              variant="filter"
              label={t.filters.customer}
              allValue=""
              value={filters.customerId ?? ""}
              onChange={(v) => setFilter("customerId", v)}
              options={[allOpt, ...view.options.customers]}
              aria-label={t.filters.customer}
            />
          )}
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
            label={t.filters.leadSource}
            allValue=""
            value={filters.leadSource ?? ""}
            onChange={(v) => setFilter("leadSource", v)}
            options={[allOpt, ...view.options.leadSources]}
            aria-label={t.filters.leadSource}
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
            <button type="button" onClick={() => go(view.periodKey, EMPTY_FILTERS)} className="text-[12px] font-medium text-os-accent hover:underline">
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
            <p className="mt-2 text-[11px] text-slate-500">{t.footNote}</p>
          </>
        )}
      </SectionCard>

      {!pending && (
        <>
          <div className="grid grid-cols-1 gap-x-3 lg:grid-cols-2 [&>*]:min-w-0">
            <CheckCard view={view} locale={locale} t={t} />
            <ChecklistCard view={view} t={t} />
          </div>
          <UnclassifiedCard view={view} locale={locale} t={t} />
        </>
      )}
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mb-2 rounded-md bg-sky-50 px-3 py-2 text-[12px] text-sky-800">{children}</p>;
}

/** 4 thẻ KPI — số lấy từ chính các dòng của bảng (pnlKpis) nên luôn khớp bảng. */
function PnlKpiCards({ view, locale, t }: { view: PnlView; locale: FinLocale; t: FinMessages }) {
  const k = pnlKpis(view.report);
  const money = (c: PnlCell) => formatCell(c, "money", locale, t);
  const pct = (c: PnlCell) => formatCell(c, "percent", locale, t);
  const lockState = pnlLockState(view.lock);
  const cards: { label: string; value: string; hint: string; dark?: boolean }[] = [
    { label: t.kpi.revenue, value: money(k.revenue.value), hint: k.revenue.ofPlan.t === "num" ? fmt(t.kpi.ofPlan, { pct: pct(k.revenue.ofPlan) }) : t.kpi.noPlan, dark: true },
    { label: t.kpi.ebitda, value: money(k.ebitda.value), hint: k.ebitda.ofRevenue.t === "num" ? fmt(t.kpi.ofRevenue, { pct: pct(k.ebitda.ofRevenue) }) : t.kpi.noRevenue },
    { label: t.kpi.npat, value: money(k.npat.value), hint: k.npat.ofRevenue.t === "num" ? fmt(t.kpi.ofRevenue, { pct: pct(k.npat.ofRevenue) }) : t.kpi.noRevenue },
    {
      label: t.kpi.period,
      value: periodLabel(view.periodKey, locale, t),
      hint: lockState === "open" ? t.kpi.open : lockState === "locked" ? t.kpi.locked : fmt(t.kpi.partial, { locked: view.lock.lockedMonths, months: view.lock.months }),
    },
  ];
  // OGS-441: số nằm trọn 1 dòng, cùng cỡ chữ cả 4 thẻ (17px điện thoại / 22px máy tính, sàn 14px; thiếu chỗ thì chia hàng) — use-kpi-fit.ts.
  const values = cards.map((c) => c.value);
  const fit = useKpiFit(values.join("\u0001"));
  const fontSize = kpiValueFontSize(groupValueEm(values));
  return (
    <div
      ref={fit.ref}
      role="group"
      aria-label={t.kpi.aria}
      style={fit.style}
      className={cn("mb-3 gap-2 [--kpi-cols:2] [--kpi-max:17px] sm:[--kpi-max:22px] lg:[--kpi-cols:4]", KPI_FIT_GRID_CLASS)}
    >
      {cards.map((c) => (
        <article
          key={c.label}
          data-kpi-card
          className={cn("@container min-w-0 rounded-xl border px-3 py-2.5 sm:px-4 sm:py-3", c.dark ? "border-os-accent bg-os-accent text-white" : "border-os-line bg-os-surface")}
        >
          <p className={cn("text-[11px] font-semibold sm:text-[12px]", c.dark ? "text-white/80" : "text-slate-500")}>{c.label}</p>
          <p className={cn("mt-1 whitespace-nowrap font-bold tabular-nums tracking-tight", c.dark ? "text-white" : "text-os-ink")} style={{ fontSize }}>
            <span data-kpi-num>{c.value}</span>
          </p>
          <p className={cn("mt-0.5 text-[11px] leading-snug sm:text-[12px]", c.dark ? "text-white/80" : "text-slate-500")}>{c.hint}</p>
        </article>
      ))}
    </div>
  );
}

/**
 * Bảng đúng 7 cột: Chỉ tiêu · Kế hoạch · % DT kế hoạch · Thực tế · % DT thực tế · Chênh lệch · % đạt / sử dụng — cột Chỉ tiêu dính bên trái khi
 * cuộn ngang (iPhone). Ô % đạt / sử dụng có chữ nhỏ "đạt" (doanh thu / lợi nhuận) hoặc "sử dụng" (chi phí).
 */
function PnlTable({ rows, locale, t }: { rows: PnlRow[]; locale: FinLocale; t: FinMessages }) {
  const th = "px-3 py-2 text-right text-[11px] font-semibold text-slate-600 whitespace-nowrap";
  const heads = [t.cols.plan, t.cols.planPct, t.cols.actual, t.cols.actualPct, t.cols.diff, t.cols.pct];
  return (
    <div className="overflow-x-auto overscroll-x-contain rounded-lg border border-os-line scrollbar-thin [-webkit-overflow-scrolling:touch]">
      <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[12px]">
        <thead className="bg-os-input">
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-[150px] border-r border-os-line bg-os-input px-3 py-2 text-left text-[11px] font-semibold text-slate-600 sm:w-[260px]">
              {t.cols.line}
            </th>
            {heads.map((h) => (
              <th key={h} scope="col" className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const strong = PNL_STRONG_ROWS.has(r.key) || r.key === "MARGIN";
            const diffTone =
              r.diff.t === "num" && r.diff.v !== 0 ? ((r.cost ? r.diff.v < 0 : r.diff.v > 0) ? "text-os-accent" : "text-red-600") : "text-slate-800";
            const td = cn("border-t border-os-line px-3 py-2 text-right tabular-nums whitespace-nowrap", strong && "bg-os-page font-bold");
            const muted = (c: PnlCell) => (c.t === "num" ? "text-slate-700" : "text-slate-400");
            return (
              <tr key={r.key}>
                <th
                  scope="row"
                  className={cn(
                    "sticky left-0 z-10 border-r border-t border-os-line px-3 py-2 text-left align-top font-medium text-slate-800",
                    strong ? "bg-os-page font-bold text-os-ink" : "bg-white",
                  )}
                >
                  {rowLabel(r.key, t)}
                  {r.key === "REVENUE" && <span className="block text-[10px] font-normal text-slate-500">{t.revenueNote}</span>}
                </th>
                <td className={cn(td, muted(r.plan))}>{formatCell(r.plan, r.unit, locale, t)}</td>
                <td className={cn(td, muted(r.planPct))}>{formatCell(r.planPct, "percent", locale, t)}</td>
                <td className={cn(td, r.actual.t === "num" ? (strong ? "text-os-ink" : "text-slate-900") : "text-slate-400")}>{formatCell(r.actual, r.unit, locale, t)}</td>
                <td className={cn(td, muted(r.actualPct))}>{formatCell(r.actualPct, "percent", locale, t)}</td>
                <td className={cn(td, r.diff.t === "num" ? diffTone : "text-slate-400")}>
                  {formatCell(r.diff, r.unit, locale, t, { signed: true, points: r.unit === "percent" })}
                </td>
                <td className={cn(td, muted(r.pct))}>
                  {formatCell(r.pct, "percent", locale, t)}
                  {r.pct.t === "num" && r.pctKind && <span className="ml-1 text-[10px] font-normal text-slate-500">{t.pctKind[r.pctKind]}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Ô "Cần kiểm trước khóa kỳ": 3 dòng checklist của kỳ đang xem (cả công ty) + link tới nơi xử lý. */
function ChecklistCard({ view, t }: { view: PnlView; t: FinMessages }) {
  const period = parsePeriodKey(view.periodKey)!;
  const open = openItemsOf(view.checklist);
  return (
    <SectionCard title={t.checklist.title} subtitle={t.checklist.subtitle}>
      <p className={cn("mb-2 rounded-md px-3 py-2 text-[12px]", open > 0 ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800")}>
        {open > 0 ? fmt(t.checklist.openItems, { n: open }) : t.checklist.allClear}
      </p>
      <ChecklistLines checklist={view.checklist} months={period.months} msgs={t} />
    </SectionCard>
  );
}

function CheckCard({ view, locale, t }: { view: PnlView; locale: FinLocale; t: FinMessages }) {
  const money = (v: number) => formatCell({ t: "num", v }, "money", locale, t);
  const line = (label: string, c: PnlCheckLine) => (
    <li className="flex flex-col gap-1 border-t border-os-line py-2 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-slate-800">{label}</p>
        <p className="text-[11px] tabular-nums text-slate-500">
          {t.check.report}: {money(c.report)} · {t.check.source}: {money(c.source)}
        </p>
      </div>
      {c.ok ? (
        <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-os-accent">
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
      <p className="mb-2 flex items-start gap-1.5 rounded-md bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">
        <CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden /> {t.check.sourceNote}
      </p>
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
    { key: "code", header: u.code, mobile: "title", cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span> },
    { key: "date", header: u.date, cell: (r) => formatYmd(r.date) },
    { key: "amount", header: u.amount, className: "text-right", cell: (r) => money(r.amountExVat) },
  ];
  const invoiceCols: OsColumn<UnclassifiedInvoice>[] = [
    { key: "code", header: u.invoice, mobile: "title", cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span> },
    { key: "contract", header: u.contract, cell: (r) => r.contractCode ?? "—" },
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
            openHref={(r) => `/finance?tab=expense&sub=expenses&edit=${encodeURIComponent(r.id)}`}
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
            // OGS-203: hóa đơn "Không gắn" hợp đồng → mở chính hóa đơn.
            openHref={(r) => (r.contractId ? `/finance/contracts/${encodeURIComponent(r.contractId)}` : `/finance/invoices/${encodeURIComponent(r.id)}`)}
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
