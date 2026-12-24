// Tab "Tình trạng" của màn Khách hàng trên điện thoại (OGS-256): nút "Lọc · n" và hàng chip trạng thái.

/** Số bộ lọc đang bật (bộ lọc có ≥ 1 giá trị) — hiện trên nút "Lọc · n"; 0 → nút chỉ ghi "Lọc". */
export function activeFilterCount(filters: readonly (readonly string[])[]): number {
  return filters.filter((f) => f.length > 0).length;
}

/**
 * Chip trạng thái đang chọn: chip người xem đã bấm (nếu trạng thái đó còn), không thì chip ĐẦU TIÊN có thương vụ (theo bộ lọc đang
 * bật), mọi trạng thái đều trống → trạng thái đầu tiên. Không có trạng thái nào → null.
 */
export function pickMobileStage(stages: readonly { id: string; deals: readonly unknown[] }[], picked: string | null): string | null {
  if (picked && stages.some((s) => s.id === picked)) return picked;
  return (stages.find((s) => s.deals.length > 0) ?? stages[0])?.id ?? null;
}
