import { DEAL_STATUS_BADGE, DEAL_STATUS_LABEL, type DealStatus } from "@/lib/crm/deal-model";

// Định dạng dùng chung của tab Deal (OGS-60).

/** Giá trị dự kiến / ngân sách theo tiền tệ của deal: "12.000.000 ₫", "1.500 US$". Trống → "—". */
export function formatDealMoney(value: number | null | undefined, currency: string | null | undefined): string {
  if (value == null) return "—";
  const cur = currency || "VND";
  try {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: cur, maximumFractionDigits: cur === "VND" ? 0 : 2 }).format(value);
  } catch {
    return `${new Intl.NumberFormat("vi-VN").format(value)} ${cur}`;
  }
}

/** Gọn cho thẻ kanban: "12 Tr ₫". */
export function formatDealMoneyCompact(value: number | null | undefined, currency: string | null | undefined): string {
  if (value == null) return "—";
  const cur = currency || "VND";
  return `${new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value)} ${cur === "VND" ? "₫" : cur}`;
}

/** Nhãn màu Deal Status — chỉ đọc. */
export function DealStatusBadge({ status }: { status: DealStatus }) {
  return (
    <span className={`inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-semibold ${DEAL_STATUS_BADGE[status]}`}>
      {DEAL_STATUS_LABEL[status]}
    </span>
  );
}

/** Chip stage có chấm màu. */
export function StageChip({ stage }: { stage: { name: string; color: string } | null }) {
  if (!stage) return <span className="text-slate-500">—</span>;
  return (
    <span className="inline-flex h-5 max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 text-[12px] font-medium text-slate-700">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: stage.color }} aria-hidden />
      <span className="truncate">{stage.name}</span>
    </span>
  );
}
