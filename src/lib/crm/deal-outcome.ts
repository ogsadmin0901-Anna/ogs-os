// Kết quả 1 deal (WorkItem loại "Deal") theo stage pipeline — THUẦN. Port từ arena src/actions/sales/orders-shape.ts
// (dealOutcome) để phần CRM không phụ thuộc Bán hàng. Test: deal-outcome.test.ts.

export type DealOutcome = "OPEN" | "WON" | "LOST";

/**
 * Phase của stage quyết định (WON / LOST; LEAD / QUALIFIED = còn mở). Stage cũ không có phase: việc DONE = Won, tên stage
 * có "lost / thua / thất bại" = Lost, "won / thắng" = Won, còn lại = mở.
 */
export function dealOutcome(status: string, stageName: string | null | undefined, stagePhase?: string | null): DealOutcome {
  if (stagePhase === "WON" || stagePhase === "LOST") return stagePhase;
  if (stagePhase === "LEAD" || stagePhase === "QUALIFIED") return "OPEN";
  if (status === "DONE") return "WON";
  const name = (stageName ?? "").toLowerCase();
  if (/\blost\b|thua|thất bại/.test(name)) return "LOST";
  if (/\bwon\b|thắng/.test(name)) return "WON";
  return "OPEN";
}
