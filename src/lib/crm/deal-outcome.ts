// Kết quả 1 deal (WorkItem loại "Deal") theo stage pipeline — THUẦN. Port từ arena src/actions/sales/orders-shape.ts
// (dealOutcome) để phần CRM không phụ thuộc Bán hàng. Test: deal-outcome.test.ts, deal-model.test.ts.

import { canonicalDealStage } from "@/lib/crm/deal-model";

export type DealOutcome = "OPEN" | "WON" | "LOST";

/**
 * Deal Status (OGS-60): stage có tên trong bảng ánh xạ cố định (Pitching / Dealing contract / Pending → Open; Sign off / Active /
 * Inactive/ Closed → Won; Cancel → Lost) quyết định trước. Stage tự thêm: phase của stage (WON / LOST; LEAD / QUALIFIED = còn mở).
 * Stage cũ không có phase: việc DONE = Won, tên stage có "lost / thua / thất bại" = Lost, "won / thắng" = Won, còn lại = mở.
 */
export function dealOutcome(status: string, stageName: string | null | undefined, stagePhase?: string | null): DealOutcome {
  const fixed = canonicalDealStage(stageName);
  if (fixed) return fixed.status;
  if (stagePhase === "WON" || stagePhase === "LOST") return stagePhase;
  if (stagePhase === "LEAD" || stagePhase === "QUALIFIED") return "OPEN";
  if (status === "DONE") return "WON";
  const name = (stageName ?? "").toLowerCase();
  if (/\blost\b|thua|thất bại/.test(name)) return "LOST";
  if (/\bwon\b|thắng/.test(name)) return "WON";
  return "OPEN";
}
