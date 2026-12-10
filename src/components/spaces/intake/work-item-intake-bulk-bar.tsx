"use client";

import { type IntakeDecision } from "@/lib/intake";
import type { DiscoverySection } from "./types";
import { useTranslations } from "next-intl";

/** Quyết định hàng loạt áp được cho từng mục (đã vào Backlog → không chọn hàng loạt). */
const BULK_DECISIONS: Record<DiscoverySection, IntakeDecision[]> = {
  proposed: ["ACCEPT", "PLAN_NEXT", "PLAN_LATER", "DECLINE"],
  next: ["ACCEPT", "PLAN_LATER", "UNPLAN", "DECLINE"],
  later: ["ACCEPT", "PLAN_NEXT", "UNPLAN", "DECLINE"],
  acceptedRecent: [],
  declined: ["REOPEN"],
};

const NEUTRAL = "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50";
const BULK_TONE: Record<IntakeDecision, string> = {
  ACCEPT: "bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800",
  PLAN_NEXT: NEUTRAL,
  PLAN_LATER: NEUTRAL,
  UNPLAN: NEUTRAL,
  DECLINE: "border border-red-200 bg-white text-red-600 hover:border-red-300 hover:bg-red-50",
  REOPEN: NEUTRAL,
  SEND_BACK: NEUTRAL,
};

interface WorkItemIntakeBulkBarProps {
  section: DiscoverySection;
  count: number;
  canEdit: boolean;
  onDecide: (decision: IntakeDecision) => void;
  onClear: () => void;
}

/**
 * Dải chọn hàng loạt NGAY DƯỚI đầu thẻ (dính trên cùng khi cuộn): "N đã chọn · Làm ngay → Backlog (N) · Tiếp theo (N) ·
 * Để sau (N) · Không làm (N) · Bỏ chọn". Nằm trong thẻ danh sách → không đẩy bộ lọc / thẻ xuống như một thanh rời.
 */
export function WorkItemIntakeBulkBar({ section, count, canEdit, onDecide, onClear }: WorkItemIntakeBulkBarProps) {
  const tlIntakeDecision = useTranslations("common.intake.decision");
  if (count === 0) return null;
  const decisions = canEdit ? BULK_DECISIONS[section] : [];
  return (
    <div role="toolbar" aria-label="Thao tác hàng loạt"
      className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-blue-200 bg-blue-50 px-3 py-1.5 sm:px-4">
      <span className="text-[12px] font-semibold text-blue-800" aria-live="polite">{count} đã chọn</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {decisions.map((decision) => (
          <button key={decision} type="button" onClick={() => onDecide(decision)}
            className={`h-7 rounded-md px-2.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${BULK_TONE[decision]}`}>
            {tlIntakeDecision(decision)} ({count})
          </button>
        ))}
        {decisions.length === 0 && <span className="text-[12px] text-blue-800">Không có quyết định hàng loạt cho mục này</span>}
      </div>
      <button type="button" onClick={onClear}
        className="ml-auto rounded px-1.5 py-0.5 text-[12px] font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
        Bỏ chọn
      </button>
    </div>
  );
}
