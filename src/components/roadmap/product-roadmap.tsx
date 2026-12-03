"use client";

import { useCallback, useDeferredValue, useMemo, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { RoadmapBoardView } from "@/components/roadmap/roadmap-board-view";
import { useRoadmapPanel } from "@/components/roadmap/roadmap-panel-host";
import { RoadmapTimelineView } from "@/components/roadmap/roadmap-timeline-view";
import { RoadmapToolbar } from "@/components/roadmap/roadmap-toolbar";
import { useRoadmapFilters } from "@/hooks/use-roadmap-filters";
import { useRoadmapView } from "@/hooks/use-roadmap-view";
import { collectAssignees } from "@/lib/backlog-filter";
import { roadmapProductSearch } from "@/lib/product-roadmap-filters";
import type { RoadmapData, RoadmapPerson } from "@/lib/product-roadmap-types";
import { vnDateOnly } from "@/lib/vn-time";

// Tab Roadmap của space Scrum (/spaces/[spaceId]/roadmap) — 2 kiểu xem trên cùng dữ liệu + bộ lọc (URL):
// - "Dòng thời gian" (mặc định): trục tháng / quý, làn goal / sản phẩm, thanh epic theo sức khoẻ, mốc goal + release;
// - "Theo giai đoạn" (?view=board): bảng Đang làm · Tiếp theo · Sau này · Chưa lên lịch.
// Khác tab Timeline (lưới ngày / tuần chi tiết của team): Roadmap trả lời "khi nào xong cái gì, cho goal nào".

interface ProductRoadmapProps {
  data: RoadmapData;
  currentUser: RoadmapPerson;
}

export function ProductRoadmap({ data, currentUser }: ProductRoadmapProps) {
  const router = useRouter();
  const [switching, startSwitch] = useTransition();
  const state = useRoadmapFilters(currentUser.id);
  const deferredQuery = useDeferredValue(state.query);
  const filters = useMemo(() => ({ ...state.filters, q: deferredQuery }), [state.filters, deferredQuery]);
  const today = useMemo(() => vnDateOnly(), []);
  const panel = useRoadmapPanel();
  const { view, setView } = useRoadmapView();

  const people = useMemo(
    () => collectAssignees([currentUser], [...data.epics, ...data.items], currentUser.id),
    [currentUser, data.epics, data.items],
  );
  const changeProduct = useCallback((key: string) => {
    if (key === data.productKey) return;
    startSwitch(() => router.push(`/spaces/${data.space.id}/roadmap${roadmapProductSearch(window.location.search, key)}`));
  }, [data.productKey, data.space.id, router]);

  const toolbar = (summary: readonly string[], extra?: ReactNode) => (
    <RoadmapToolbar data={data} state={state} view={view.view} onViewChange={(v) => setView({ view: v })} summary={summary}
      people={people} currentUserId={currentUser.id} switching={switching} onProductChange={changeProduct}>
      {extra}
    </RoadmapToolbar>
  );

  return (
    <div className="space-y-3" aria-busy={switching}>
      {data.capped && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          Space có quá nhiều epic / việc — roadmap chỉ hiện một phần. Chọn 1 sản phẩm để xem đủ.
        </p>
      )}
      {view.view === "board" ? (
        <RoadmapBoardView data={data} filters={filters} state={state} today={today} toolbar={toolbar} onOpenItem={panel.openItem} />
      ) : (
        <RoadmapTimelineView data={data} filters={filters} state={state} view={view} setView={setView} today={today}
          toolbar={toolbar} onOpenItem={panel.openItem} />
      )}
      {panel.element}
    </div>
  );
}
