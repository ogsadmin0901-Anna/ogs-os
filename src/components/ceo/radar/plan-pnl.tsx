"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import type { PlanPnlRow } from "@/lib/ceo/radar-plan-model";
import { PlanAlert } from "@/components/ceo/radar/plan-ui";
import { cn } from "@/lib/utils";

// Khối D · P&L Summary của tab 1 (OGS-338). Bảng 7 cột: Hạng mục · Budget năm · % Revenue · Budget kỳ chọn · Actual kỳ chọn · % Revenue ·
// Chênh lệch. Cơ sở tiền ghi ở đầu bảng: GỒM VAT, PIT cho cả Budget và Actual (Lương / Bảo hiểm không chịu VAT). Budget theo kịch bản đang áp dụng (đổi ngay khi kéo thông số); Actual chỉ đọc Finance (không có ô nhập). Tiền đủ chữ số, dấu
// phân cách, canh phải. Ô trống: Actual chưa có nguồn → "Chưa có dữ liệu"; Budget không có trong model / % khi Doanh thu = 0 → "—".
// Không đọc được Finance → báo lỗi trong khối + Thử lại (Budget vẫn hiện).
// OGS-362: kiểu bảng theo mockup (.table-wrap cuộn ngang trong khung — trang không cuộn ngang ở 390px), tiền kèm ₫.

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
  // OGS-362: tiền đủ chữ số kèm ₫ (không «tr», «tỷ»).
  const money = (v: number | null) => (v === null ? "—" : f.money(Math.round(v)));
  const pct = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : f.percent(v, 1));
  const error = rows.some((r) => r.actual.kind === "error");
  const profit = rows.find((r) => r.key === "PROFIT");
  const missing = profit?.missingGroups ?? [];
  // Commission chưa có nguồn số thực tế → Lợi nhuận thực tế lệch Budget kỳ đúng bằng Commission kế hoạch: ghi ngay dưới ô Chênh lệch.
  const commissionBudget = rows.find((r) => r.key === "COMMISSION")?.budgetPeriod ?? 0;

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="cp-note">{t("intro", { scenario: scenarioLabel, period: periodLabel })}</p>
        <p data-pnl-basis className="text-[12px] font-medium text-[var(--cp-ink)]">
          {t("basis")}
        </p>
      </div>
      {error && <PlanAlert message={t("loadError")} retryLabel={t("retry")} onRetry={onRetry} retrying={retrying} />}
      <div className="cp-table-wrap">
        <table className="cp-table min-w-[860px]">
          <caption className="sr-only">{t("caption")}</caption>
          <thead>
            <tr>
              <th scope="col" className="cp-sticky">
                {t("cols.item")}
              </th>
              <th scope="col" className="cp-num">
                {t("cols.budgetYear")}
              </th>
              <th scope="col" className="cp-num">
                {t("cols.pctRevenue")}
              </th>
              <th scope="col" className="cp-num">
                {t("cols.budgetPeriod")}
              </th>
              <th scope="col" className="cp-num">
                {t("cols.actualPeriod")}
              </th>
              <th scope="col" className="cp-num">
                {t("cols.pctRevenue")}
              </th>
              <th scope="col" className="cp-num">
                {t("cols.diff")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const strong = r.key === "REVENUE" || r.key === "PROFIT";
              const good = r.diff !== null && r.diff !== 0 && (r.cost ? r.diff < 0 : r.diff > 0);
              const bad = r.diff !== null && r.diff !== 0 && !good;
              return (
                <tr key={r.key} data-pnl-row={r.key} className={strong ? "cp-strong" : undefined}>
                  <th scope="row" className="cp-sticky whitespace-nowrap">
                    {t(`rows.${r.key}`)}
                    {r.missingGroups.length > 0 && (
                      <span className="mt-0.5 block text-[11px] font-normal text-[#94601b]">
                        {t("missingNote", { groups: r.missingGroups.map((g) => t(`groups.${g}`)).join(" / ") })}
                      </span>
                    )}
                  </th>
                  <td className="cp-num">{money(r.budgetYear)}</td>
                  <td className="cp-num text-[var(--cp-muted)]">{pct(r.budgetYearPct)}</td>
                  <td className="cp-num">{money(r.budgetPeriod)}</td>
                  <td className="cp-num">
                    {r.actual.kind === "value" ? (
                      money(r.actual.value)
                    ) : r.actual.kind === "missing" ? (
                      <span className="text-[12px] font-normal text-[var(--cp-muted)]">{t("noData")}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="cp-num text-[var(--cp-muted)]">{pct(r.actualPct)}</td>
                  <td className={cn("cp-num", good && "cp-good", bad && "cp-bad")}>
                    {r.diff === null ? "—" : `${r.diff > 0 ? "+" : ""}${money(r.diff)}`}
                    {r.key === "PROFIT" && r.diff !== null && commissionBudget > 0 && (
                      <span data-pnl-profit-diff-note className="mt-0.5 block whitespace-normal text-[11px] font-normal text-[var(--cp-muted)]">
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
      <ul className="cp-notes">
        <li>{t("noteBudget")}</li>
        <li>{t("noteActual")}</li>
        {missing.length > 0 && <li>{t("noteMissing")}</li>}
        <li>{t("noteCommission")}</li>
      </ul>
    </div>
  );
}
