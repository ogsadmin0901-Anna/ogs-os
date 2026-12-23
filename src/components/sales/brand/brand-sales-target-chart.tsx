"use client";

import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslations } from "next-intl";
import { CHART_INK } from "@/components/calendar/chart-ink";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatMoneyCompact, formatNumber, monthName } from "@/lib/locale-format";
import type { SalesMonthRow } from "@/lib/crm/brand-sales-target-model";

// Chart tab "Mục tiêu GMV/NMV" (OGS-213, recharts — nạp động ssr:false): theo 12 tháng, CỘT = mục tiêu, ĐƯỜNG = thực tế của 1 chỉ tiêu
// (GMV hoặc NMV — nút chuyển ở panel). Tháng chưa có số thực tế: đường đứt quãng (không vẽ 0).

const AXIS_TICK = { fontSize: 11, fill: CHART_INK.axis };
const TARGET_COLOR = "#cbd5e1";
const ACTUAL_COLOR = "#2563eb";
const INITIAL_SIZE = { width: 1, height: 1 };

export function BrandSalesTargetChart({ rows, metric }: { rows: readonly SalesMonthRow[]; metric: "gmv" | "nmv" }) {
  const t = useTranslations("components.sales.brandPage.salesTarget");
  const locale = useAppLocale();
  const data = rows.map((r) => ({
    label: locale === "en" ? monthName(r.month, locale) : t("thangNgan", { month: r.month }),
    target: metric === "gmv" ? r.gmv_target : r.nmv_target,
    actual: metric === "gmv" ? r.gmv_actual : r.nmv_actual,
  }));
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL_SIZE}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: CHART_INK.baseline }} tickMargin={6} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => formatMoneyCompact(v, locale)} />
        <Tooltip
          cursor={{ fill: CHART_INK.cursor }}
          formatter={(value, name) => [formatNumber(typeof value === "number" ? value : null, locale, 0), String(name)]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="target" name={t("chartMucTieu")} fill={TARGET_COLOR} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        <Line
          type="linear"
          dataKey="actual"
          name={t("chartThucTe")}
          stroke={ACTUAL_COLOR}
          strokeWidth={2}
          dot={{ r: 3, fill: ACTUAL_COLOR, stroke: "#fff", strokeWidth: 1.5 }}
          connectNulls={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
