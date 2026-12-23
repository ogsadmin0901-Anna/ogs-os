// Chip / chấm màu trạng thái khách & deal (OGS-124 · UX-13) — 1 bộ màu dùng chung cho thẻ khách, bảng, hồ sơ, bộ lọc, kanban,
// Bảng tổng quan. Màu đọc từ dữ liệu (Trạng thái hồ sơ / Pipeline Stage); rỗng → slate. Màu sinh ở status-color-model.ts.

import type { CSSProperties, ReactNode } from "react";
import { statusChipColors } from "@/lib/crm/status-color-model";

/** Style nền nhạt + viền + chữ đậm của chip (cho chỗ cần tự dựng thẻ, vd nút). */
export function statusChipStyle(color: string | null | undefined): CSSProperties {
  const c = statusChipColors(color);
  return { backgroundColor: c.background, borderColor: c.border, color: c.text };
}

const SIZE = {
  sm: "h-5 px-2 text-[11px]",
  md: "px-2 py-0.5 text-[12px]",
} as const;

export function StatusChip({
  color,
  children,
  size = "md",
  className = "",
  title,
}: {
  color: string | null | undefined;
  children: ReactNode;
  size?: keyof typeof SIZE;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-full border font-semibold leading-tight ${SIZE[size]} ${className}`}
      style={statusChipStyle(color)}
      title={title}
    >
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/** Chấm màu trạng thái (ô lọc, tiêu đề cột kanban). */
export function StatusDot({ color, className = "h-2.5 w-2.5" }: { color: string | null | undefined; className?: string }) {
  // data-os-dot: theme Tối thêm viền sáng mảnh cho chấm (globals.css, OGS-184) — màu từ dữ liệu giữ nguyên.
  return <span data-os-dot className={`inline-block shrink-0 rounded-full ${className}`} style={{ backgroundColor: statusChipColors(color).dot }} aria-hidden />;
}

/** Thêm chấm màu trạng thái vào lựa chọn của ô chọn Trạng thái hồ sơ (lựa chọn "Chưa có" / id lạ giữ nguyên). */
export function withStatusDots<T extends { value: string }>(
  options: readonly T[],
  statuses: readonly { id: string; color: string | null }[],
): (T & { leading?: ReactNode })[] {
  const colors = new Map(statuses.map((s) => [s.id, s.color]));
  return options.map((o) => (colors.has(o.value) ? { ...o, leading: <StatusDot color={colors.get(o.value)} /> } : o));
}
