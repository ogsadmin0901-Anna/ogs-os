"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { SectionCard } from "@/components/os/os-ui";
import { useFormat } from "@/components/i18n/use-format";
import { CASH_CHART_COLOR, type CashChartSeries } from "@/components/ceo/ceo-cash-charts";
import { hasAnyValue, type CashAgingPoint, type CashBudgetPoint, type CashForecast, type CashMonthPoint } from "@/lib/ceo/ceo-cash-model";

// 4 biểu đồ của tab Dòng tiền & Công nợ (OGS-340), đúng thứ tự spec: Dòng tiền theo tháng · Tuổi nợ phải thu / phải trả · Dự báo 30/60/90
// ngày · Ngân sách duyệt so với Đã chi. Mỗi khối có 3 trạng thái: đang tải (khung xám khi nạp thư viện biểu đồ; cả khối chờ máy chủ nằm ở
// CeoCashSkeleton), trống ("Chưa có dữ liệu" khi mọi số = 0) và lỗi (null = máy chủ không đọc được nguồn). Tiền gồm VAT; trục rút gọn, chú
// thích đủ chữ số. Chỉ xem — không có nút sửa.

const CashBarChart = dynamic(() => import("@/components/ceo/ceo-cash-charts").then((m) => m.CashBarChart), {
  ssr: false,
  loading: () => <div aria-hidden className="h-full w-full animate-pulse rounded-lg bg-os-soft" />,
});

export interface CashChartsData {
  /** null = lỗi đọc giao dịch ngân hàng. */
  monthly: CashMonthPoint[] | null;
  /** null = lỗi đọc AR & AP. */
  aging: CashAgingPoint[] | null;
  forecast: CashForecast | null;
  budget: CashBudgetPoint[];
}

const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

function ChartBlock({ id, title, subtitle, state, note, children }: { id: string; title: string; subtitle: string; state: "ok" | "empty" | "error"; note?: ReactNode; children: ReactNode }) {
  const t = useTranslations("components.ceo.cash");
  return (
    <SectionCard id={id} title={title} subtitle={subtitle} className="mb-0">
      {state === "error" ? (
        <p role="alert" data-screen-state="error" className="flex h-64 items-center justify-center text-center text-[13px] text-os-danger">
          {t("loiKhoi")}
        </p>
      ) : state === "empty" ? (
        <p data-screen-state="empty" className="flex h-64 items-center justify-center text-center text-[13px] text-os-muted">
          {t("chuaCoDuLieu")}
        </p>
      ) : (
        <div className="h-64">{children}</div>
      )}
      {note && state === "ok" && <p className="mt-2 text-[12px] text-os-muted">{note}</p>}
    </SectionCard>
  );
}

export function CeoCashChartsPanel({ data }: { data: CashChartsData }) {
  const t = useTranslations("components.ceo.cash.charts");
  const f = useFormat();
  const fmt = { formatMoney: (v: number) => f.money(v), formatAxis: (v: number) => f.moneyCompact(v) };
  const stateOf = (points: readonly object[] | null): "ok" | "empty" | "error" =>
    points === null ? "error" : hasAnyValue(points) ? "ok" : "empty";

  const cashSeries: CashChartSeries[] = [
    { key: "inflow", label: t("thucThu"), color: CASH_CHART_COLOR.inflow },
    { key: "outflow", label: t("thucChi"), color: CASH_CHART_COLOR.outflow },
    { key: "net", label: t("thuan"), color: CASH_CHART_COLOR.net, kind: "line" },
  ];
  const agingSeries: CashChartSeries[] = [
    { key: "receivable", label: t("phaiThu"), color: CASH_CHART_COLOR.receivable },
    { key: "payable", label: t("phaiTra"), color: CASH_CHART_COLOR.payable },
  ];
  const forecastSeries: CashChartSeries[] = [
    { key: "inflow", label: t("duThu"), color: CASH_CHART_COLOR.inflow },
    { key: "outflow", label: t("duChi"), color: CASH_CHART_COLOR.outflow },
    { key: "net", label: t("thuan"), color: CASH_CHART_COLOR.net, kind: "line" },
  ];
  const budgetSeries: CashChartSeries[] = [
    { key: "budget", label: t("nganSachDuyet"), color: CASH_CHART_COLOR.budget },
    { key: "spent", label: t("daChi"), color: CASH_CHART_COLOR.spent },
  ];
  const later = data.forecast?.later;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" data-ceo-cash-charts>
      <ChartBlock id="ceo-cash-flow" title={t("dongTien.tieuDe")} subtitle={t("dongTien.phuDe")} state={stateOf(data.monthly)}>
        <CashBarChart data={(data.monthly ?? []).map((p) => ({ ...p, label: monthLabel(p.month) }))} series={cashSeries} {...fmt} />
      </ChartBlock>
      <ChartBlock id="ceo-cash-aging" title={t("tuoiNo.tieuDe")} subtitle={t("tuoiNo.phuDe")} state={stateOf(data.aging)}>
        <CashBarChart data={(data.aging ?? []).map((p) => ({ ...p, label: t(`tuoiNo.khoang.${p.key}`) }))} series={agingSeries} {...fmt} />
      </ChartBlock>
      <ChartBlock
        id="ceo-cash-forecast"
        title={t("duBao.tieuDe")}
        subtitle={t("duBao.phuDe")}
        state={stateOf(data.forecast?.points ?? null)}
        note={later && later.count > 0 ? t("duBao.sau90", { count: later.count, inflow: f.money(later.inflow), outflow: f.money(later.outflow) }) : undefined}
      >
        <CashBarChart data={(data.forecast?.points ?? []).map((p) => ({ ...p, label: t(`duBao.moc.${p.key}`) }))} series={forecastSeries} {...fmt} />
      </ChartBlock>
      <ChartBlock id="ceo-cash-budget" title={t("nganSach.tieuDe")} subtitle={t("nganSach.phuDe")} state={stateOf(data.budget)}>
        <CashBarChart data={data.budget.map((p) => ({ ...p, label: monthLabel(p.month) }))} series={budgetSeries} {...fmt} />
      </ChartBlock>
    </div>
  );
}
