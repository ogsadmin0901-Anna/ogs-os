"use client";

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import type { RadarTier } from "@/lib/ceo/radar-model";
import { cn } from "@/lib/utils";
import { textWidthEm } from "@/components/ceo/radar/radar-settings-model";

// Khối dùng chung của màn CEO Radar (OGS-303): màu (nền xanh rêu đậm, chữ nhấn xanh lá nhạt — mockup Anna), thẻ, dòng số tiền canh
// phải, mục gập, thanh Tier 3 màu. Số chưa có → "N/A" (không ghi 0).
// OGS-308: số tiền luôn nằm gọn trong ô (đủ chữ số, không viết tắt, không cắt ₫) — số lớn co cỡ chữ theo bề rộng ô (FitMoney), dòng số
// tiền xuống hàng khi nhãn + số không đủ chỗ (MoneyRow).

export const RADAR_COLOR = {
  received: "#4ade80",
  expected: "#fb923c",
  accent: "#c5f27a",
  muted: "#9fb8a3",
  grid: "#2f4434",
  tier: { A: "#a3e635", B: "#2dd4bf", C: "#f472b6" } satisfies Record<RadarTier, string>,
} as const;

export const RADAR_CARD = "rounded-xl border border-[#2f4434] bg-[#1f3024] p-4";

/**
 * OGS-362: chữ của ô trống. Mặc định (không bọc Provider — Tab 2 «CEO Radar») = "N/A" như cũ; Tab 1 «Mục tiêu kinh doanh» bọc Provider với
 * «Chưa có dữ liệu» để mọi mảnh dùng chung nằm trong Tab 1 ghi đúng chữ của Tab 1.
 */
export const RadarEmptyTextContext = createContext<string | null>(null);

/** Chữ ô trống của màn đang xem (xem RadarEmptyTextContext). */
export function useRadarEmptyText(): string {
  const t = useTranslations("components.ceo.radar");
  return useContext(RadarEmptyTextContext) ?? t("na");
}

/** Tiền đủ chữ số, dấu chấm hàng nghìn, ₫; null → N/A (Tab 1: «Chưa có dữ liệu»). */
export function useRadarFormat() {
  const f = useFormat();
  const na = useRadarEmptyText();
  return {
    locale: f.locale,
    na,
    money: (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? na : f.money(v)),
    pct: (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? na : f.percent(v, 1)),
    num: (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? na : f.number(v, 0)),
    /** Trục biểu đồ: "1,3 tỷ" / "164 tr". */
    compact: (v: number) => f.moneyCompact(v),
    dateTime: (iso: string) => f.dateTime(iso),
  };
}

export function RadarCard({ title, badge, className, children }: { title?: ReactNode; badge?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn(RADAR_CARD, "min-w-0", className)}>
      {(title || badge) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h3 className="text-[14px] font-semibold text-[#e6f2df]">{title}</h3>}
          {badge}
        </div>
      )}
      {children}
    </section>
  );
}

/** Nhãn "gồm VAT, PIT" ở các ô tiền. */
export function GrossTag() {
  const t = useTranslations("components.ceo.radar");
  return <span className="rounded-full border border-[#3d5a44] px-2 py-0.5 text-[11px] text-[#9fb8a3]">{t("gross")}</span>;
}

/**
 * Số tiền lớn co cỡ chữ theo bề rộng ô chứa (container query): cỡ = bề rộng ô / bề rộng chuỗi, kẹp trong [12px, maxPx] — đủ chữ số, không
 * xuống dòng giữa số, không tràn. Ô rộng (desktop) → giữ đúng cỡ maxPx như cũ. `maxPx` đổi theo màn được: truyền class đặt biến
 * --fit-max (vd "[--fit-max:22px] sm:[--fit-max:26px]") và bỏ maxPx.
 */
export function FitMoney({ value, maxPx, className }: { value: string; maxPx?: number; className?: string }) {
  const style = { fontSize: `clamp(12px, calc(100cqi / ${textWidthEm(value).toFixed(2)}), var(--fit-max, ${maxPx ?? 20}px))` } as CSSProperties;
  return (
    <div className="@container w-full min-w-0">
      <p className={cn("whitespace-nowrap font-bold leading-tight tabular-nums", className)} style={style}>
        {value}
      </p>
    </div>
  );
}

/** Dòng nhãn — số (số canh phải, không xuống dòng giữa số; hẹp quá thì số xuống hàng dưới, vẫn canh phải). */
export function MoneyRow({
  label,
  value,
  sub,
  dot,
  strong,
  valueClassName,
}: {
  label: ReactNode;
  value: string;
  sub?: string;
  dot?: string;
  strong?: boolean;
  /** Màu riêng của số (vd Gap âm đỏ). */
  valueClassName?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-1">
      <span className="flex min-w-0 items-center gap-2 text-[13px] text-[#b9cdb9]">
        {dot && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: dot }} />}
        <span className="min-w-0">{label}</span>
      </span>
      <span className="ml-auto flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 text-right tabular-nums">
        <span className={cn("whitespace-nowrap text-[13px]", strong ? "font-semibold text-[#e6f2df]" : "text-[#dbe9d6]", valueClassName)}>{value}</span>
        {sub && <span className="whitespace-nowrap text-[12px] text-[#9fb8a3]">{sub}</span>}
      </span>
    </div>
  );
}

/** Mục gập (details) — tiêu đề + nhãn phụ bên phải. */
export function RadarCollapsible({
  title,
  aside,
  open,
  onToggle,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details className={cn(RADAR_CARD, "group p-0")} open={open} onToggle={(e) => onToggle?.((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] font-semibold text-[#e6f2df] [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{title}</span>
        <span className="flex shrink-0 items-center gap-2">
          {aside}
          <ChevronDown size={18} aria-hidden className="text-[#9fb8a3] transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="border-t border-[#2f4434] px-4 py-3">{children}</div>
    </details>
  );
}

/** Thanh Tier 3 màu (A xanh lá, B xanh ngọc, C hồng) theo số khách. */
export function TierBar({ counts, ariaLabel }: { counts: Record<RadarTier, number>; ariaLabel: string }) {
  const total = counts.A + counts.B + counts.C;
  return (
    <div role="img" aria-label={ariaLabel} className="flex h-3 w-full overflow-hidden rounded-full bg-[#2a3d2e]">
      {total > 0 &&
        (["A", "B", "C"] as const).map((tier) =>
          counts[tier] > 0 ? <span key={tier} style={{ width: `${(counts[tier] / total) * 100}%`, background: RADAR_COLOR.tier[tier] }} /> : null,
        )}
    </div>
  );
}
