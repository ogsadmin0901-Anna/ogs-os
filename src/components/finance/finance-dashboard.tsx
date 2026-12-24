"use client";

import { useTranslations } from "next-intl";
import { KpiCard, KpiGrid, SectionCard } from "@/components/os/os-ui";
import { useFinFmt } from "@/components/finance/finance-ui";
import { finMessages, type FinLocale } from "@/lib/finance/pnl-i18n";
import { formatCell, periodLabel, PNL_STRONG_ROWS, rowLabel } from "@/lib/finance/pnl-model";
import type { DashboardView } from "@/lib/finance/finance-dashboard-model";
import { cn } from "@/lib/utils";

// Tab Dashboard của /finance V6.3 (OGS-201, màn W09): 4 thẻ số + bảng P&L 3 tháng gần nhất (không biểu đồ). Cách tính:
// finance-dashboard-model.ts. Tiền đủ chữ số, phân cách nghìn, canh phải (không viết tắt "tỷ" / "tr").

export function FinanceDashboard({ view, locale }: { view: DashboardView; locale: FinLocale }) {
  const t = useTranslations("components.finance.dashboard");
  const f = useFinFmt();
  const pt = finMessages(locale);
  const monthText = periodLabel(view.month, locale, pt);
  const toText = f.ymd(view.to);
  const money = (n: number) => f.vnd(n);
  return (
    <div className="min-w-0">
      <p className="mb-3 text-[12px] text-os-muted">{t("tinhTheoNgay", { date: toText })}</p>
      {view.empty && (
        <p role="status" className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-800">
          {t("chuaCoDuLieu")}
        </p>
      )}
      <KpiGrid cols={4} className="mb-[var(--os-block-gap)]">
        <KpiCard label={t("doanhThuThang")} chip={monthText} value={money(view.revenueMonth)} hint={t("doanhThuGoiY")} />
        <KpiCard
          label={t("soDuNganHang")}
          value={money(view.bankBalance)}
          hint={
            <>
              {t("toiNgay", { date: toText })}
              {view.scoped && <span className="mt-0.5 block font-medium text-os-warning">{t("khongTheoBoLoc")}</span>}
            </>
          }
        />
        <KpiCard label={t("phaiThu")} value={money(view.receivable)} hint={t("phaiThuGoiY", { date: toText })} />
        <KpiCard label={t("phaiTra")} value={money(view.payable)} hint={t("phaiTraGoiY", { date: toText })} />
      </KpiGrid>
      <SectionCard title={t("pnlTieuDe")} subtitle={t("pnlGoiY")}>
        <div className="overflow-x-auto rounded-lg border border-os-line scrollbar-thin">
          <table className="w-full min-w-[560px] border-collapse text-[12px]">
            <thead className="bg-os-input">
              <tr>
                <th scope="col" className="sticky left-0 z-10 w-[150px] bg-os-input px-3 py-2 text-left text-[11px] font-semibold text-slate-600 sm:w-[260px]">
                  {pt.cols.line}
                </th>
                {view.pnl.months.map((m) => (
                  <th key={m} scope="col" className="whitespace-nowrap px-3 py-2 text-right text-[11px] font-semibold text-slate-600">
                    {periodLabel(m, locale, pt)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.pnl.rows.map((r) => {
                const strong = PNL_STRONG_ROWS.has(r.key);
                return (
                  <tr key={r.key} className={cn("border-t border-os-line", strong && "bg-os-page")}>
                    <th
                      scope="row"
                      className={cn(
                        "sticky left-0 z-10 px-3 py-2 text-left align-top font-medium text-slate-800",
                        strong ? "bg-os-page font-bold text-os-ink" : "bg-white",
                      )}
                    >
                      {rowLabel(r.key, pt)}
                      {r.key === "REVENUE" && <span className="block text-[10px] font-normal text-slate-500">{pt.revenueNote}</span>}
                    </th>
                    {r.cells.map((c, i) => (
                      <td key={view.pnl.months[i]} className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", strong ? "font-bold text-os-ink" : "text-slate-900")}>
                        {formatCell(c, r.unit, locale, pt)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">{pt.footNote}</p>
      </SectionCard>
    </div>
  );
}
