"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import type { CashflowAmounts, ClientCashflow } from "@/lib/ceo/radar-plan-model";
import { RADAR_COLOR } from "@/components/ceo/radar/radar-ui";
import { PlanAlert } from "@/components/ceo/radar/plan-ui";
import { cn } from "@/lib/utils";

// Khối E · Client Cashflow của tab 1 (OGS-338) — chỉ đọc. Mỗi khách đúng 1 dòng: Client · Brand · Tier · Doanh thu ghi nhận · Đã thu · Dự
// thu tiếp · Tổng thu dự kiến · Đã chi · Dự chi tiếp · Tổng chi dự kiến · Cọc · Thu hộ (cọc / thu hộ cột riêng, không cộng vào doanh thu /
// đã thu). Tiền gồm VAT, PIT, đủ chữ số, dấu phân cách, canh phải. Dòng tổng cuối bảng. Không đọc được Finance → báo lỗi trong khối.
// OGS-362: kiểu bảng theo mockup (.table-wrap cuộn ngang trong khung, cột Client dính trái), tiền kèm ₫.

const AMOUNT_COLS = ["recognized", "received", "expected", "totalIn", "spent", "toSpend", "totalOut", "deposit", "collection"] as const satisfies readonly (keyof CashflowAmounts)[];
const STRONG_COLS: ReadonlySet<keyof CashflowAmounts> = new Set<keyof CashflowAmounts>(["totalIn", "totalOut"]);

export function PlanCashflowTable({
  data,
  periodLabel,
  onRetry,
  retrying,
}: {
  data: ClientCashflow | null;
  periodLabel: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  const t = useTranslations("components.ceo.plan.cashflow");
  const f = useFormat();
  // OGS-362: tiền đủ chữ số kèm ₫ (không «tr», «tỷ»).
  const money = (v: number) => f.money(Math.round(v));

  if (!data) return <PlanAlert message={t("loadError")} retryLabel={t("retry")} onRetry={onRetry} retrying={retrying} />;

  return (
    <div className="space-y-3">
      <p className="cp-note">{t("intro", { period: periodLabel })}</p>
      {data.rows.length === 0 ? (
        <p data-screen-state="empty" className="cp-empty-box">
          {t("empty")}
        </p>
      ) : (
        <div className="cp-table-wrap max-h-[70vh]">
          <table className="cp-table min-w-[1480px]">
            <caption className="sr-only">{t("caption")}</caption>
            <thead className="sticky top-0 z-10">
              <tr>
                <th scope="col" className="cp-sticky z-20">
                  {t("cols.client")}
                </th>
                <th scope="col">{t("cols.brand")}</th>
                <th scope="col">{t("cols.tier")}</th>
                {AMOUNT_COLS.map((c) => (
                  <th key={c} scope="col" className="cp-num">
                    {t(`cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.customerId ?? "none"} data-cashflow-row={r.customerId ?? "none"}>
                  <th scope="row" className="cp-sticky max-w-[16rem]">
                    <span className="line-clamp-2 break-words">{r.customerId ? (r.name ?? "—") : t("noCustomer")}</span>
                  </th>
                  <td className="max-w-[14rem]">
                    <span className="line-clamp-2 break-words">{r.brands.length ? r.brands.join(", ") : "—"}</span>
                  </td>
                  <td className="whitespace-nowrap">
                    {r.tier ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: RADAR_COLOR.tier[r.tier] }} />
                        {r.tier}
                      </span>
                    ) : (
                      <span title={t("noTierHint")}>—</span>
                    )}
                  </td>
                  {AMOUNT_COLS.map((c) => (
                    <td key={c} className={cn("cp-num", STRONG_COLS.has(c) && "font-semibold")}>
                      {money(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3} className="cp-sticky">
                  {t("total", { count: data.rows.filter((r) => r.customerId).length })}
                </th>
                {AMOUNT_COLS.map((c) => (
                  <td key={c} className="cp-num">
                    {money(data.total[c])}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <ul className="cp-notes">
        <li>{t("noteMoney")}</li>
        <li>{t("noteIn")}</li>
        <li>{t("noteOut")}</li>
        <li>{t("noteDeposit")}</li>
      </ul>
    </div>
  );
}
