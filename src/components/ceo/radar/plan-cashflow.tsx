"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import type { CashflowAmounts, ClientCashflow } from "@/lib/ceo/radar-plan-model";
import { RADAR_COLOR } from "@/components/ceo/radar/radar-ui";
import { cn } from "@/lib/utils";

// Khối E · Client Cashflow của tab 1 (OGS-338) — chỉ đọc. Mỗi khách đúng 1 dòng: Client · Brand · Tier · Doanh thu ghi nhận · Đã thu · Dự
// thu tiếp · Tổng thu dự kiến · Đã chi · Dự chi tiếp · Tổng chi dự kiến · Cọc · Thu hộ (cọc / thu hộ cột riêng, không cộng vào doanh thu /
// đã thu). Tiền gồm VAT, PIT, đủ chữ số, dấu phân cách, canh phải. Dòng tổng cuối bảng. Không đọc được Finance → báo lỗi trong khối.

const AMOUNT_COLS = ["recognized", "received", "expected", "totalIn", "spent", "toSpend", "totalOut", "deposit", "collection"] as const satisfies readonly (keyof CashflowAmounts)[];
const STRONG_COLS: ReadonlySet<keyof CashflowAmounts> = new Set<keyof CashflowAmounts>(["totalIn", "totalOut"]);

const TH = "whitespace-nowrap px-3 py-2 text-[12px] font-medium text-[#9fb8a3]";
const TD = "whitespace-nowrap px-3 py-2 text-right tabular-nums";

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
  const money = (v: number) => f.number(Math.round(v), 0);

  if (!data) {
    return (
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
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-[#9fb8a3]">{t("intro", { period: periodLabel })}</p>
      {data.rows.length === 0 ? (
        <p data-screen-state="empty" className="rounded-lg bg-[#182a1d] px-3 py-6 text-center text-[13px] text-[#9fb8a3]">
          {t("empty")}
        </p>
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded-lg border border-[#2f4434]">
          <table className="w-full min-w-[1280px] border-collapse text-[13px]">
            <caption className="sr-only">{t("caption")}</caption>
            <thead className="sticky top-0 z-10 bg-[#182a1d]">
              <tr>
                <th scope="col" className={cn(TH, "sticky left-0 z-20 bg-[#182a1d] text-left")}>
                  {t("cols.client")}
                </th>
                <th scope="col" className={cn(TH, "text-left")}>
                  {t("cols.brand")}
                </th>
                <th scope="col" className={cn(TH, "text-left")}>
                  {t("cols.tier")}
                </th>
                {AMOUNT_COLS.map((c) => (
                  <th key={c} scope="col" className={cn(TH, "text-right")}>
                    {t(`cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2f4434]">
              {data.rows.map((r) => (
                <tr key={r.customerId ?? "none"} data-cashflow-row={r.customerId ?? "none"}>
                  <th scope="row" className="sticky left-0 max-w-[16rem] bg-[#1f3024] px-3 py-2 text-left font-medium text-[#e6f2df]">
                    <span className="line-clamp-2 break-words">{r.customerId ? (r.name ?? "—") : t("noCustomer")}</span>
                  </th>
                  <td className="max-w-[14rem] px-3 py-2 text-left text-[#dbe9d6]">
                    <span className="line-clamp-2 break-words">{r.brands.length ? r.brands.join(", ") : "—"}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-left text-[#dbe9d6]">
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
                    <td key={c} className={cn(TD, STRONG_COLS.has(c) ? "font-semibold text-[#f1f8ec]" : "text-[#dbe9d6]")}>
                      {money(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#182a1d]">
              <tr>
                <th scope="row" colSpan={3} className="sticky left-0 bg-[#182a1d] px-3 py-2 text-left font-semibold text-[#f1f8ec]">
                  {t("total", { count: data.rows.filter((r) => r.customerId).length })}
                </th>
                {AMOUNT_COLS.map((c) => (
                  <td key={c} className={cn(TD, "font-semibold text-[#c5f27a]")}>
                    {money(data.total[c])}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-[#9fb8a3]">
        <li>{t("noteMoney")}</li>
        <li>{t("noteIn")}</li>
        <li>{t("noteOut")}</li>
        <li>{t("noteDeposit")}</li>
      </ul>
    </div>
  );
}
