// Phase của lead / deal CRM (docs/specs/CRM-lead-dashboard.md mục 5) — THUẦN (server + client + test).
// Phase không lưu trên deal: suy ra từ stage hiện tại (CrmPipelineStage.phase). Deal chỉ lưu MỐC lần đầu vào
// Qualified / Won / Lost để dashboard tính Q-lead rate & Win rate.

export const LEAD_PHASES = ["LEAD", "QUALIFIED", "WON", "LOST"] as const;
export type LeadPhase = (typeof LEAD_PHASES)[number];

export const LEAD_PHASE_LABEL: Record<LeadPhase, string> = {
  LEAD: "Lead",
  QUALIFIED: "Qualified",
  WON: "Won",
  LOST: "Lost",
};

/** Màu chuỗi trên biểu đồ (Won xanh lá — dưới cùng cột chồng). Đã kiểm validate_palette (light): đạt CVD / độ tách;
 *  Lead (vàng) dưới 3:1 so với nền → luôn có chú giải + nhãn số trong tooltip / bảng. */
export const LEAD_PHASE_COLOR: Record<LeadPhase, string> = {
  WON: "#008300",
  QUALIFIED: "#2a78d6",
  LEAD: "#eda100",
  LOST: "#e34948",
};

/** Thứ tự chồng cột từ DƯỚI lên: Won dưới cùng → Qualified → Lead → Lost trên cùng. */
export const LEAD_PHASE_STACK: readonly LeadPhase[] = ["WON", "QUALIFIED", "LEAD", "LOST"];

export function isLeadPhase(value: unknown): value is LeadPhase {
  return typeof value === "string" && (LEAD_PHASES as readonly string[]).includes(value);
}

export interface LeadMilestones {
  qualifiedAt: Date | null;
  wonAt: Date | null;
  lostAt: Date | null;
}

/**
 * Mốc mới khi deal vào stage có phase `next` (null = không có stage → coi như LEAD).
 * - QUALIFIED: ghi qualifiedAt nếu trống; bỏ wonAt / lostAt (kéo lùi từ Won hoặc mở lại từ Lost).
 * - WON: ghi qualifiedAt + wonAt nếu trống; bỏ lostAt.
 * - LOST: ghi lostAt nếu trống; bỏ wonAt; giữ qualifiedAt.
 * - LEAD: bỏ wonAt / lostAt; giữ qualifiedAt (đã từng qualified vẫn tính).
 * Trả về chỉ những mốc thay đổi (rỗng = không cần ghi).
 */
export function milestonePatch(current: LeadMilestones, next: LeadPhase | null, now: Date): Partial<LeadMilestones> {
  const phase = next ?? "LEAD";
  const target: LeadMilestones = { ...current };
  if (phase === "QUALIFIED" || phase === "WON") target.qualifiedAt = current.qualifiedAt ?? now;
  target.wonAt = phase === "WON" ? (current.wonAt ?? now) : null;
  target.lostAt = phase === "LOST" ? (current.lostAt ?? now) : null;

  const patch: Partial<LeadMilestones> = {};
  for (const key of ["qualifiedAt", "wonAt", "lostAt"] as const) {
    if ((current[key]?.getTime() ?? null) !== (target[key]?.getTime() ?? null)) patch[key] = target[key];
  }
  return patch;
}

/** Phase để vẽ / đếm: theo stage hiện tại; không có stage → LEAD. */
export function phaseOf(stagePhase: LeadPhase | null | undefined): LeadPhase {
  return stagePhase ?? "LEAD";
}
