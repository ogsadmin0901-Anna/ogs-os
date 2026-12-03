"use client";

import { useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { parseRoadmapView, roadmapViewSearch, type RoadmapViewState } from "@/lib/roadmap-view-params";

// Kiểu xem của tab Roadmap trên URL (?view= / ?zoom= / ?from= / ?lanes=) — đọc qua useSearchParams, ghi bằng
// history.replaceState (Next đồng bộ useSearchParams, không tải lại dữ liệu), như bộ lọc (use-roadmap-filters).

export interface RoadmapViewControl {
  view: RoadmapViewState;
  setView: (patch: Partial<RoadmapViewState>) => void;
}

export function useRoadmapView(): RoadmapViewControl {
  const params = useSearchParams();
  const view = useMemo(() => parseRoadmapView(params), [params]);
  const setView = useCallback((patch: Partial<RoadmapViewState>) => {
    const { pathname, search, hash } = window.location;
    const next = roadmapViewSearch(search, patch);
    if (next !== search) window.history.replaceState(null, "", `${pathname}${next}${hash}`);
  }, []);
  return { view, setView };
}
