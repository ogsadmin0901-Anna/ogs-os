"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import type { PlanPnlRow } from "@/lib/ceo/radar-plan-model";
import { cn } from "@/lib/utils";

// Khối D · P&L Summary của tab 1 (OGS-338). Bảng 7 cột: Hạng mục · Budget năm · % Revenue · Budget kỳ chọn · Actual kỳ chọn · % Revenue ·
// Chênh lệch. Cơ sở tiền ghi ở đầu bảng: GỒM VAT, PIT cho cả Budget và Actual (Lương / Bảo hiểm không chịu VAT). Budget theo kịch bản đang áp dụng (đổi ngay khi kéo thông số); Actual chỉ đọc Finance (không có ô nhập). Tiền đủ chữ số, dấu
// phân cách, canh phải. Ô trống: Actual chưa có nguồn → "Chưa có dữ liệu"; Budget không có trong model / % khi Doanh thu = 0 → "—".
// Không đọc được Finance → báo lỗi trong khối + Thử lại (Budget vẫn hiện).

const TH = "whitespace-nowrap px-3 py-2 text-right text-[12px] font-medium text-[#9fb8a3]";
const TD = "whitespace-nowrap px-3 py-2 text-right tabular-nums";

export function PlanPnlTable({
  rows,
  periodLabel,
  scenarioLabel,
  onRetry,
  retrying,
}: {
  rows: PlanPnlRow[];
  periodLabel: string;
  scenarioLabel: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  const t = useTranslations("components.ceo.plan.pnl");
  const f = useFormat();
  const money = (v: number | null) => (v === null ? "—" : f.number(Math.round(v), 0));
  const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : f.percent(v, 1));
  const error = rows.some((r) => r.actual.kind === "error");
  const profit = rows.find((r) => r.key === "PROFIT");
  const missing = profit?.missingGroups ?? [];
  // Commission chưa có nguồn số thực tế → Lợi nhuận thực tế lệch Budget kỳ đúng bằng Commission kế hoạch: ghi ngay dưới ô Chênh lệch.
  const commissionBudget = rows.find((r) => r.key === "COMMISSION")?.budgetPeriod ?? 0;

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="text-[12px] text-[#9fb8a3]">{t("intro", { scenario: scenarioLabel, period: periodLabel })}</p>
        <p data-pnl-basis className="text-[12px] font-medium text-[#dbe9d6]">
          {t("basis")}
        </p>
      </div>
      {error && (
        <div role="alert" data-screen-state="error" className="flex flex-wrap items-center gap-3 rounded-lg bg-rose-500/10 px-3 py-2 text-[13px] text-rose-200">
          <AlertTriangle size={15} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1">{t("loadError")}</span>
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-300/50 px-3 text-[13px] font-medium hover:bg-rose-300/10 disabled:opacity-50"
          >
            <RefreshCw size={14} aria-hidden />
            {t("retry")}
          </button>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-[#2f4434]">
        <table className="w-full min-w-[760px] border-collapse text-[13px]">
          <caption className="sr-only">{t("caption")}</caption>
          <thead className="bg-[#182a1d]">
            <tr>
              <th scope="col" className={cn(TH, "sticky left-0 bg-[#182a1d] text-left")}>
                {t("cols.item")}
              </th>
              <th scope="col" className={TH}>
                {t("cols.budgetYear")}
              </th>
              <th scope="col" className={TH}>
                {t("cols.pctRevenue")}
              </th>
              <th scope="col" className={TH}>
                {t("cols.budgetPeriod")}
              </th>
              <th scope="col" className={TH}>
                {t("cols.actualPeriod")}
              </th>
              <th scope="col" className={TH}>
                {t("cols.pctRevenue")}
              </th>
              <th scope="col" className={TH}>
                {t("cols.diff")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2f4434]">
            {rows.map((r) => {
              const strong = r.key === "REVENUE" || r.key === "PROFIT";
              const good = r.diff !== null && r.diff !== 0 && (r.cost ? r.diff < 0 : r.diff > 0);
              const bad = r.diff !== null && r.diff !== 0 && !good;
              return (
                <tr key={r.key} data-pnl-row={r.key} className={strong ? "bg-[#1b2c20]" : undefined}>
                  <th scope="row" className={cn("sticky left-0 whitespace-nowrap bg-[#1f3024] px-3 py-2 text-left font-medium", strong ? "text-[#f1f8ec]" : "text-[#dbe9d6]")}>
                    {t(`rows.${r.key}`)}
                    {r.missingGroups.length > 0 && (
                      <span className="mt-0.5 block text-[11px] font-normal text-amber-200">
                        {t("missingNote", { groups: r.missingGroups.map((g) => t(`groups.${g}`)).join(" / ") })}
                      </span>
                    )}
                  </th>
                  <td className={cn(TD, strong ? "font-semibold text-[#f1f8ec]" : "text-[#dbe9d6]")}>{money(r.budgetYear)}</td>
                  <td className={cn(TD, "text-[#9fb8a3]")}>{pct(r.budgetYearPct)}</td>
                  <td className={cn(TD, "text-[#dbe9d6]")}>{money(r.budgetPeriod)}</td>
                  <td className={cn(TD, strong ? "font-semibold text-[#c5f27a]" : "text-[#e6f2df]")}>
                    {r.actual.kind === "value" ? (
                      money(r.actual.value)
                    ) : r.actual.kind === "missing" ? (
                      <span className="text-[12px] font-normal text-[#9fb8a3]">{t("noData")}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={cn(TD, "text-[#9fb8a3]")}>{pct(r.actualPct)}</td>
                  <td className={cn(TD, good ? "text-emerald-300" : bad ? "text-rose-300" : "text-[#dbe9d6]")}>
                    {r.diff === null ? "—" : `${r.diff > 0 ? "+" : ""}${money(r.diff)}`}
                    {r.key === "PROFIT" && r.diff !== null && commissionBudget > 0 && (
                      <span data-pnl-profit-diff-note className="mt-0.5 block whitespace-normal text-[11px] font-normal text-[#9fb8a3]">
                        {t("profitDiffNote", { amount: money(commissionBudget) })}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-[#9fb8a3]">
        <li>{t("noteBudget")}</li>
        <li>{t("noteActual")}</li>
        {missing.length > 0 && <li>{t("noteMissing")}</li>}
        <li>{t("noteCommission")}</li>
      </ul>
    </div>
  );
}
