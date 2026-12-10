"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { Goal as GoalGlyph } from "lucide-react";
import type { TimelineGoal } from "@/lib/goal-types";
import { LEGACY_GOALS_PARAM, NO_GOAL_KEY, goalSelectionSearch, readGoalParam } from "@/lib/timeline-goal-focus";
import { useTranslations } from "next-intl";

// Bộ lọc Goal của Timeline space (1 goal, lưu ở URL ?goal=) và mục "Gắn goal…" của epic.

export { NO_GOAL_KEY };

export interface GoalSelection {
  /** goalId / NO_GOAL_KEY đang chọn (null = không lọc). */
  selected: string | null;
  /** Goal biết được trong phiên (kể cả goal vừa bị gỡ hết epic → vẫn hiện trạng thái trống "Gắn epic"). */
  goalsById: ReadonlyMap<string, TimelineGoal>;
  setSelected: (id: string | null) => void;
}

function writeSearch(nextSearch: string, mode: "push" | "replace") {
  const { pathname, search, hash } = window.location;
  if (nextSearch === search) return;
  const url = `${pathname}${nextSearch}${hash}`;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

/**
 * Goal đang lọc trên Timeline — lưu ở URL (?goal=id / none) để chia sẻ được, back/forward chạy được.
 * Đổi bằng history.pushState (Next đồng bộ useSearchParams) → không tải lại dữ liệu trang.
 * Link cũ ?goals=a,b → lấy goal đầu, viết lại URL thành ?goal=a (replaceState, không thêm bước lịch sử).
 */
export function useGoalSelection(goals: readonly TimelineGoal[], enabled: boolean): GoalSelection {
  const params = useSearchParams();
  const raw = enabled ? readGoalParam(params) : null;
  const hasLegacy = enabled && params.has(LEGACY_GOALS_PARAM);
  const seenRef = useRef<Map<string, TimelineGoal>>(new Map());
  const goalsById = useMemo(() => {
    const merged = new Map(seenRef.current);
    for (const g of goals) merged.set(g.id, g);
    seenRef.current = merged;
    return merged as ReadonlyMap<string, TimelineGoal>;
  }, [goals]);
  const selected = raw !== null && (raw === NO_GOAL_KEY || goalsById.has(raw)) ? raw : null;

  useEffect(() => {
    if (hasLegacy) writeSearch(goalSelectionSearch(window.location.search, raw), "replace");
  }, [hasLegacy, raw]);

  const setSelected = useCallback((id: string | null) => {
    writeSearch(goalSelectionSearch(window.location.search, id), "push");
  }, []);
  return { selected, goalsById, setSelected };
}

/** Mục "Gắn goal…" trong menu "…" của dòng epic. */
export function TimelineGoalMenuItem({ onClick }: { onClick: () => void }) {
  const t = useTranslations("components.spaces.timelineGoalOptions");
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50">
      <GoalGlyph size={12} strokeWidth={2} aria-hidden className="shrink-0" />
      {t("ganGoal")}
    </button>
  );
}
