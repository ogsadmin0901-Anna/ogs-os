import { campaignStatusInfo, contactStatusInfo } from "@/lib/crm/campaign";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Mảnh giao diện dùng chung của chiến dịch (không state).

export function CampaignStatusBadge({ status }: { status: string }) {
  const tl = useTranslations("common.crmLabels");
  const s = campaignStatusInfo(status);
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.tone}`}>{tl(`campaignStatus.${s.value}`)}</span>;
}

export function ContactStatusBadge({ status }: { status: string }) {
  const tl = useTranslations("common.crmLabels");
  const s = contactStatusInfo(status);
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.tone}`}>{tl(`contactStatus.${s.value}`)}</span>;
}

/** Thanh tiến độ mảnh (0–1). */
export function ProgressBar({ value, className = "" }: { value: number | null; className?: string }) {
  const pct = Math.round((value ?? 0) * 100);
  return (
    <span className={`block h-1.5 w-full overflow-hidden rounded-full bg-slate-100 ${className}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span className="block h-full rounded-full bg-blue-500" style={{ width: `${pct}%` }} />
    </span>
  );
}

export const formatDateVn = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

export function dateRange(t: Translate, start: string | null, end: string | null): string {
  if (start && end) return `${formatDateVn(start)} – ${formatDateVn(end)}`;
  if (start) return t("tu", { value: formatDateVn(start) });
  if (end) return t("den", { value: formatDateVn(end) });
  return "";
}
