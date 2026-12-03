// Điểm Discovery (Impact / Reach / Effort) — luật thuần, dùng chung cho server action + UI.

export type DiscoveryScore = {
  impact: number;
  reach: number;
  effort: number;
  reasons: { impact: string; reach: string; effort: string };
};

const REASON_MAX = 500;
const AXES = [
  { key: "impact", label: "Impact" },
  { key: "reach", label: "Reach" },
  { key: "effort", label: "Effort" },
] as const;

/** Ưu tiên = Impact × Reach ÷ Effort, làm tròn 1 chữ số thập phân. Chưa chấm điểm → null. */
export function discoveryPriority(
  s: { impact: number; reach: number; effort: number } | null,
): number | null {
  if (!s) return null;
  return Math.round(((s.impact * s.reach) / s.effort) * 10) / 10;
}

/** Kiểm đầu vào chấm điểm: 3 số nguyên 1–5, mỗi điểm kèm lý do ≤ 500 ký tự. Ném Error tiếng Việt khi sai. */
export function parseDiscoveryScore(input: unknown): DiscoveryScore {
  if (!input || typeof input !== "object") throw new Error("Thiếu điểm Discovery");
  const raw = input as Record<string, unknown>;
  const rawReasons =
    raw.reasons && typeof raw.reasons === "object" ? (raw.reasons as Record<string, unknown>) : {};
  const out = { reasons: {} } as DiscoveryScore;
  for (const { key, label } of AXES) {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 5) {
      throw new Error(`${label} phải là số nguyên từ 1 đến 5`);
    }
    const reason = typeof rawReasons[key] === "string" ? (rawReasons[key] as string).trim() : "";
    if (!reason) throw new Error(`Nhập lý do cho ${label}`);
    if (reason.length > REASON_MAX) throw new Error(`Lý do của ${label} tối đa ${REASON_MAX} ký tự`);
    out[key] = v;
    out.reasons[key] = reason;
  }
  return out;
}
