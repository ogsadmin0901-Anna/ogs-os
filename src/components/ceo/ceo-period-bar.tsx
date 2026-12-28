"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import {
  CEO_PERIOD_COOKIE,
  CEO_PERIOD_COOKIE_MAX_AGE,
  CEO_PERIOD_MODES,
  CEO_PERIOD_PARAM,
  CEO_PERIOD_YEARS,
  ceoPeriodParam,
  ceoPeriodRange,
  changeCeoPeriod,
  defaultCeoPeriod,
  parseCeoPeriodValue,
  type CeoPeriodMode,
  type CeoPeriodPatch,
} from "@/lib/ceo/ceo-period-model";

// Bộ chọn kỳ CHUNG trên đầu CEO Command Center (OGS-337): Kỳ (Năm / Quý / Tháng / YTD) · Năm (2026 / 2027) · Quý hoặc Tháng. Đổi kỳ →
// ghi ?ky= lên URL (giữ các tham số khác của tab) + nhớ vào cookie (đổi tab, mở link nội bộ không mang ?ky= vẫn giữ kỳ) → máy chủ vẽ
// lại tab với kỳ mới. `linked` = tab đang mở có theo kỳ chung không; chưa theo (Dòng tiền, Hiệu suất… — US từng tab sẽ nối) → dòng
// gợi ý "chưa theo kỳ chung".

const fmt = (ymd: string) => ymd.split("-").reverse().join("/");

/** `label` = chữ đứng trước ô chọn (mặc định «Kỳ»; tab Dòng tiền & Công nợ ghi «Kỳ báo cáo» như mockup — OGS-361). */
export function CeoPeriodBar({ value, today, linked, label }: { value: string; today: string; linked: boolean; label?: string }) {
  const t = useTranslations("components.ceo.shell.period");
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const period = parseCeoPeriodValue(value, today) ?? defaultCeoPeriod(today);
  const range = ceoPeriodRange(period);

  const apply = (patch: CeoPeriodPatch) => {
    const ky = ceoPeriodParam(changeCeoPeriod(period, patch));
    if (ky === value) return;
    document.cookie = `${CEO_PERIOD_COOKIE}=${ky}; path=/ceo; max-age=${CEO_PERIOD_COOKIE_MAX_AGE}; samesite=lax`;
    const sp = new URLSearchParams(window.location.search);
    sp.set(CEO_PERIOD_PARAM, ky);
    startTransition(() => router.replace(`${pathname}?${sp.toString()}`, { scroll: false }));
  };

  const modeOptions = CEO_PERIOD_MODES.map((m) => ({ value: m, label: t(`modes.${m}`) }));
  const yearOptions = CEO_PERIOD_YEARS.map((y) => ({ value: String(y), label: String(y) }));
  const quarterOptions = [1, 2, 3, 4].map((q) => ({ value: String(q), label: t("quarterOption", { quarter: q }) }));
  const monthOptions = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: t("monthOption", { month: i + 1 }) }));

  return (
    <div
      role="group"
      aria-label={label ?? t("label")}
      aria-busy={pending || undefined}
      data-ceo-period={value}
      className="flex min-w-0 flex-col gap-1.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-medium text-os-muted">{label ?? t("label")}</span>
        <CustomSelect size="sm" aria-label={t("modeAria")} value={period.mode} options={modeOptions} disabled={pending} onChange={(v) => apply({ mode: v as CeoPeriodMode })} />
        <CustomSelect size="sm" aria-label={t("yearAria")} value={String(period.year)} options={yearOptions} disabled={pending} onChange={(v) => apply({ year: Number(v) })} />
        {period.mode === "quarter" && (
          <CustomSelect size="sm" aria-label={t("subAria")} value={String(period.quarter)} options={quarterOptions} disabled={pending} onChange={(v) => apply({ quarter: Number(v) })} />
        )}
        {period.mode === "month" && (
          <CustomSelect size="sm" aria-label={t("subAria")} value={String(period.month)} options={monthOptions} disabled={pending} onChange={(v) => apply({ month: Number(v) })} />
        )}
        <span className="text-[12px] tabular-nums text-os-muted" data-ceo-period-range>
          {range.empty ? t("ytdEmpty", { year: period.year }) : t("range", { from: fmt(range.from), to: fmt(range.to) })}
        </span>
        {pending && (
          <span role="status" className="text-[12px] text-os-muted">
            {t("dangDoi")}
          </span>
        )}
      </div>
      {!linked && (
        <p className="text-[12px] text-os-muted" data-ceo-period-not-linked>
          {t("notLinked")}
        </p>
      )}
    </div>
  );
}
