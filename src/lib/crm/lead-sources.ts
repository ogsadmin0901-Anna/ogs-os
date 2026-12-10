// Nguồn lead mặc định của space CRM (theo field "Nguồn khách (Kênh)" trên Jira CRM) — THUẦN.

/** Bảng màu phân loại 8 ô (thứ tự cố định, đã kiểm CVD) — màu nguồn lead trên biểu đồ đi theo NGUỒN, không theo hạng. */
export const LEAD_SOURCE_PALETTE = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"] as const;

/** Màu "Khác" / "Chưa gán" trên biểu đồ (trung tính, lùi về sau). */
export const OTHER_COLOR = "#a3a3a3";
export const UNASSIGNED_COLOR = "#d4d4d4";

/**
 * Thứ tự trong ô chọn (sau "Chưa gán" = để trống): PMAX đầu tiên, "Khác" luôn cuối (OGS-90). Màu giữ theo nguồn như trước.
 * Cùng tên / thứ tự với file SQL prisma/sql/2026-12-10-ogs90-lead-source-pmax.sql (space đang có).
 */
export const DEFAULT_LEAD_SOURCES = [
  { name: "PMAX", color: LEAD_SOURCE_PALETTE[6] },
  { name: "B2B / Cộng tác viên", color: LEAD_SOURCE_PALETTE[0] },
  { name: "Facebook Ads", color: LEAD_SOURCE_PALETTE[1] },
  { name: "Website", color: LEAD_SOURCE_PALETTE[2] },
  { name: "Fanpage", color: LEAD_SOURCE_PALETTE[3] },
  // OGS-57 — Nguồn theo spec CRM 10.3.
  { name: "Giới thiệu", color: LEAD_SOURCE_PALETTE[5] },
  { name: "Chủ động tiếp cận", color: LEAD_SOURCE_PALETTE[7] },
  { name: "Inbound", color: LEAD_SOURCE_PALETTE[0] },
  { name: "Khách cũ tái ký", color: LEAD_SOURCE_PALETTE[1] },
  { name: "Khác", color: LEAD_SOURCE_PALETTE[4] },
] as const;

/** Tên cũ của nguồn PMAX (OGS-57) — OGS-90 đổi thành "PMAX". */
export const LEGACY_PMAX_SOURCE_NAME = "Đối tác PMAX";

export function defaultLeadSources(spaceId: string) {
  return DEFAULT_LEAD_SOURCES.map((s, order) => ({ ...s, order, spaceId }));
}

/** Màu người mang lead về: theo thứ tự cố định của thành viên (không theo hạng). */
export function personColor(stableIndex: number): string {
  return LEAD_SOURCE_PALETTE[((stableIndex % LEAD_SOURCE_PALETTE.length) + LEAD_SOURCE_PALETTE.length) % LEAD_SOURCE_PALETTE.length];
}
