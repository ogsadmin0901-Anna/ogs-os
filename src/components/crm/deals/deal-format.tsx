import { intlLocaleOf, type AppLocale } from "@/i18n/locale";
import { formatMoney } from "@/lib/locale-format";
import { DEAL_STATUS_BADGE, type DealStatus } from "@/lib/crm/deal-model";
import { statusChipStyle } from "@/components/crm/status-chip";
import { useProfileStatusText } from "@/components/crm/use-profile-status-text";
import { useTranslations } from "next-intl";

// Định dạng dùng chung của tab Deal (OGS-60).

/** Giá trị dự kiến / ngân sách theo tiền tệ của deal: "12.000.000 ₫", "1.500 US$". Trống → "—". */
export function formatDealMoney(value: number | null | undefined, currency: string | null | undefined, locale: AppLocale = "vi"): string {
  if (value == null) return "—";
  const cur = currency || "VND";
  // EN (OGS-73): "VND 12,000,000" như bộ định dạng chung; tiền tệ khác theo en-US ("$1,500.00").
  if (locale !== "vi" && cur === "VND") return formatMoney(value, locale);
  try {
    return new Intl.NumberFormat(intlLocaleOf(locale), { style: "currency", currency: cur, maximumFractionDigits: cur === "VND" ? 0 : 2 }).format(value);
  } catch {
    return `${new Intl.NumberFormat(intlLocaleOf(locale)).format(value)} ${cur}`;
  }
}

/** Gọn cho thẻ kanban: "12 Tr ₫". */
export function formatDealMoneyCompact(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: AppLocale = "vi",
): string {
  if (value == null) return "—";
  const cur = currency || "VND";
  if (locale !== "vi") return `${new Intl.NumberFormat(intlLocaleOf(locale), { notation: "compact", maximumFractionDigits: 1 }).format(value)} ${cur}`;
  return `${new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value)} ${cur === "VND" ? "₫" : cur}`;
}

/** Nhãn màu Deal Status — chỉ đọc. */
export function DealStatusBadge({ status }: { status: DealStatus }) {
  const tlDealStatus = useTranslations("common.dealStatus");
  return (
    <span className={`inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-semibold ${DEAL_STATUS_BADGE[status]}`}>
      {tlDealStatus(status)}
    </span>
  );
}

/** Chip stage — cùng bộ màu với chip Trạng thái hồ sơ (OGS-124: nền nhạt + chữ đậm theo màu của stage). */
export function StageChip({ stage }: { stage: { name: string; color: string } | null }) {
  const statusText = useProfileStatusText(); // OGS-288: tên stage chuẩn chưa đổi → tiếng Việt
  if (!stage) return <span className="text-slate-500">—</span>;
  const name = statusText(stage.name);
  return (
    <span className="inline-flex h-5 max-w-full items-center rounded-full border px-2 text-[12px] font-semibold" style={statusChipStyle(stage.color)} title={name}>
      <span className="truncate">{name}</span>
    </span>
  );
}
