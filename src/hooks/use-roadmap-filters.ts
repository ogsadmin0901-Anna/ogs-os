"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { paramsFromSearch } from "@/lib/backlog-filter";
import { parseRoadmapFilters, roadmapFiltersToSearch } from "@/lib/product-roadmap-filters";
import { DEFAULT_ROADMAP_FILTERS, type RoadmapFilters } from "@/lib/product-roadmap-types";

// Bộ lọc Roadmap nằm trên URL (chia sẻ link mở đúng bộ lọc): đọc qua useSearchParams, ghi bằng history.replaceState
// (Next đồng bộ useSearchParams, không tải lại dữ liệu). Ô tìm kiếm giữ chữ cục bộ, ghi URL sau khi ngừng gõ.

const QUERY_DEBOUNCE_MS = 300;

function replaceSearch(nextSearch: string) {
  const { pathname, search, hash } = window.location;
  if (nextSearch !== search) window.history.replaceState(null, "", `${pathname}${nextSearch}${hash}`);
}

export interface RoadmapFilterState {
  /** Bộ lọc trên URL (q = giá trị đã ghi). */
  filters: RoadmapFilters;
  /** Chữ đang gõ trong ô tìm kiếm (lọc theo giá trị này). */
  query: string;
  setQuery: (value: string) => void;
  setFilter: <K extends Exclude<keyof RoadmapFilters, "q">>(key: K, value: RoadmapFilters[K]) => void;
  /** Bỏ người / tìm kiếm / đã xong (giữ sản phẩm, nhóm). */
  clearFilters: () => void;
}

export function useRoadmapFilters(currentUserId: string): RoadmapFilterState {
  const params = useSearchParams();
  const filters = useMemo(() => parseRoadmapFilters(paramsFromSearch(params), currentUserId), [params, currentUserId]);
  const [query, setQueryState] = useState(filters.q);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const write = useCallback(
    (patch: Partial<RoadmapFilters>) => {
      const current = parseRoadmapFilters(paramsFromSearch(window.location.search), currentUserId);
      replaceSearch(roadmapFiltersToSearch(window.location.search, { ...current, ...patch }, currentUserId));
    },
    [currentUserId],
  );

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => write({ q: value }), QUERY_DEBOUNCE_MS);
    },
    [write],
  );

  const setFilter = useCallback<RoadmapFilterState["setFilter"]>((key, value) => write({ [key]: value }), [write]);

  const clearFilters = useCallback(() => {
    window.clearTimeout(timerRef.current);
    setQueryState("");
    const current = parseRoadmapFilters(paramsFromSearch(window.location.search), currentUserId);
    replaceSearch(roadmapFiltersToSearch(window.location.search, { ...DEFAULT_ROADMAP_FILTERS, group: current.group }, currentUserId));
  }, [currentUserId]);

  return { filters, query, setQuery, setFilter, clearFilters };
}
