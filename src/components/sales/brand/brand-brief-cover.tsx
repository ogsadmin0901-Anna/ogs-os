"use client";

import { useTranslations } from "next-intl";
import { coverText, readableTextColor } from "@/lib/crm/brand-brief-model";

// Xem trước bìa deck của Brief đề xuất (OGS-199): khung 16:9 tô màu theme đang áp dụng (PMAX #0A14F0 / OGS #377301 / màu chính của
// Theme theo Brand), logo nhãn, tên nhãn, tên concept, dòng "Đề xuất hợp tác" theo Ngôn ngữ deck (A08), kỳ (B04–B05) và 1 khối KPI mục
// tiêu NMV cả kỳ (B03); chân bìa ghi đơn vị (PMAX / OGS theo khung báo giá). Chỉ xem trước trên màn — deck thật do OGS-200 soạn.

export interface BriefCoverProps {
  brandName: string;
  conceptName?: string;
  logoUrl?: string | null;
  /** Màu nền (#RRGGBB) — null = chưa xác định theme (khung báo giá trống). */
  color: string | null;
  secondary?: string;
  /** Ngôn ngữ deck (A08). */
  lang?: string;
  start?: string;
  end?: string;
  target?: number;
  agency: "PMAX" | "OGS";
}

const monthYear = (ymd?: string) => (ymd ? `${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : null);

export function BrandBriefCover({ brandName, conceptName, logoUrl, color, secondary, lang, start, end, target, agency }: BriefCoverProps) {
  const t = useTranslations("components.sales.brandPage.brief.cover");
  const en = lang === "EN";
  const deck = coverText(lang);
  const bg = color ?? "#94A3B8";
  const ink = readableTextColor(bg);
  const period = [monthYear(start), monthYear(end)].filter(Boolean).join(" – ");
  const money = typeof target === "number" ? `${new Intl.NumberFormat(en ? "en-US" : "vi-VN").format(target)} ₫` : null;
  return (
    <figure className="min-w-0" data-brief-cover>
      <div
        className="relative flex aspect-video w-full min-w-0 flex-col justify-between overflow-hidden rounded-lg border border-os-line p-4"
        style={{ backgroundColor: bg, color: ink }}
      >
        <div className="flex min-w-0 items-start justify-between gap-3">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- ảnh logo từ kho file / link ngoài, không qua next/image
            <img src={logoUrl} alt={t("logoAlt")} className="h-9 max-w-[45%] rounded bg-white/90 object-contain p-1" />
          ) : (
            <span />
          )}
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider opacity-80">{deck.proposal}</span>
        </div>
        <div className="min-w-0">
          <p className="truncate text-[20px] font-bold leading-tight" data-cover-brand>
            {brandName || "—"}
          </p>
          {conceptName && <p className="mt-0.5 truncate text-[13px] font-medium opacity-90">{conceptName}</p>}
          {period && <p className="mt-1 text-[11px] opacity-80">{period}</p>}
        </div>
        <div className="flex min-w-0 items-end justify-between gap-3">
          <div
            className="min-w-0 rounded-md px-2.5 py-1.5"
            style={{ backgroundColor: secondary ?? "rgba(255,255,255,0.16)", color: secondary ? readableTextColor(secondary) : ink }}
            data-cover-kpi
          >
            <p className="text-[9px] font-medium uppercase tracking-wide opacity-80">{deck.kpi}</p>
            <p className="truncate text-[13px] font-semibold tabular-nums">{money ?? "—"}</p>
          </div>
          <span className="shrink-0 text-[12px] font-bold tracking-widest" data-cover-agency>
            {agency}
          </span>
        </div>
      </div>
      <figcaption className="mt-1.5 text-[11px] text-os-muted">{color ? t("ghiChu") : t("chuaCoTheme")}</figcaption>
    </figure>
  );
}
