"use client";

import { formatHm } from "@/lib/calendar-task-metrics";
import type { ProductWeekSummary } from "@/lib/product-week/types";
import { ProgressBar } from "./product-week-ui";
import { useTranslations } from "next-intl";

// Tổng quan tuần của 1 sản phẩm: % trung bình (lớn) + thanh, chip số việc · xong · quá hạn · giờ đã xếp lịch · số người.

type ChipTone = "slate" | "emerald" | "rose";

const CHIP_TONE: Record<ChipTone, string> = {
  slate: "border-slate-200 bg-white text-slate-900",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
  rose: "border-rose-200 bg-rose-50 text-rose-700",
};

function SummaryChip({ value, label, tone = "slate" }: { value: string; label: string; tone?: ChipTone }) {
  return (
    <li className={`flex items-baseline gap-1.5 rounded-md border px-2.5 py-1 ${CHIP_TONE[tone]}`}>
      <span className="text-[15px] font-semibold tabular-nums">{value}</span>
      <span className="text-[12px] text-slate-600">{label}</span>
    </li>
  );
}

interface ProductWeekSummaryStripProps {
  productName: string;
  summary: ProductWeekSummary;
  peopleCount: number;
  /** Đang lọc 1 người → số liệu chỉ của người đó (ghi rõ trên dải). */
  personName?: string | null;
}

export function ProductWeekSummaryStrip({ productName, summary, peopleCount, personName = null }: ProductWeekSummaryStripProps) {
  const t = useTranslations("components.calendar.productWeek.productWeekSummary");
  const avg = summary.avgProgress;
  const tone = avg !== null && avg >= 100 ? "done" : "active";
  return (
    <section aria-labelledby="product-week-summary-heading" className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:gap-5">
      <div className="flex min-w-0 items-center gap-3 sm:w-72 sm:shrink-0">
        <p className="shrink-0 text-[34px] font-bold leading-none tabular-nums text-slate-900" aria-hidden>
          {avg === null ? "—" : avg}
          {avg !== null && <span className="ml-0.5 text-[18px] font-semibold text-slate-500">%</span>}
        </p>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h3 id="product-week-summary-heading" className="truncate text-[13px] font-semibold text-slate-800" title={productName}>
            {productName}
          </h3>
          <ProgressBar value={avg} label={t("tienDoTrungBinhTuan", { productName })} tone={tone} className="h-2" />
          <p className="text-[12px] text-slate-500" data-product-summary-scope={personName ? "person" : "all"}>
            {personName ? t("tienDoTrungBinhTuan2", { personName }) : t("tienDoTrungBinhCa")}
          </p>
        </div>
      </div>
      <ul aria-label={t("soLieuTuan")} className="flex flex-wrap gap-1.5">
        <SummaryChip value={String(summary.tasks)} label={t("viec")} />
        <SummaryChip value={String(summary.done)} label={t("xong")} tone="emerald" />
        <SummaryChip value={String(summary.overdue)} label={t("quaHan")} tone={summary.overdue > 0 ? "rose" : "slate"} />
        <SummaryChip value={formatHm(summary.scheduledMinutes)} label={t("daXepLich")} />
        {!personName && <SummaryChip value={String(peopleCount)} label={t("nguoiThamGia")} />}
      </ul>
    </section>
  );
}
