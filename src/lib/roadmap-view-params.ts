import { monthKey, parseMonthKey, type MonthIndex, type RoadmapZoom } from "@/lib/roadmap-months";

// Kiểu xem của tab Roadmap ↔ URL (THUẦN). Giá trị mặc định không ghi lên URL:
//   ?view=board      → Bảng giai đoạn (mặc định: Dòng thời gian)
//   ?zoom=quarter    → trục theo quý (mặc định: theo tháng)
//   ?from=YYYY-MM    → tháng đầu trục (mặc định: quanh hôm nay)
//   ?lanes=product   → làn theo sản phẩm (mặc định: theo goal)
// KHÔNG dùng ?month= / ?scale= (bộ lọc Roadmap coi đó là tham số cũ của bản Gantt và xoá khi ghi URL).

export type RoadmapView = "timeline" | "board";
export type RoadmapLaneMode = "goal" | "product";

export const ROADMAP_VIEWS: readonly { value: RoadmapView; label: string; title: string }[] = [
  { value: "timeline", label: "Dòng thời gian", title: "Epic xếp theo tháng trên trục thời gian, làn theo goal / sản phẩm" },
  { value: "board", label: "Theo giai đoạn", title: "Bảng cột Đang làm · Tiếp theo · Sau này · Chưa lên lịch" },
];

export const ROADMAP_LANE_MODES: readonly { value: RoadmapLaneMode; label: string }[] = [
  { value: "goal", label: "Goal" },
  { value: "product", label: "Sản phẩm" },
];

export const VIEW_PARAMS = { view: "view", zoom: "zoom", from: "from", lanes: "lanes" } as const;

export interface RoadmapViewState {
  view: RoadmapView;
  zoom: RoadmapZoom;
  from: MonthIndex | null;
  lanes: RoadmapLaneMode;
}

export const DEFAULT_ROADMAP_VIEW: RoadmapViewState = { view: "timeline", zoom: "month", from: null, lanes: "goal" };

type ParamReader = Pick<URLSearchParams, "get">;

export function parseRoadmapView(params: ParamReader): RoadmapViewState {
  return {
    view: params.get(VIEW_PARAMS.view) === "board" ? "board" : "timeline",
    zoom: params.get(VIEW_PARAMS.zoom) === "quarter" ? "quarter" : "month",
    from: parseMonthKey(params.get(VIEW_PARAMS.from)),
    lanes: params.get(VIEW_PARAMS.lanes) === "product" ? "product" : "goal",
  };
}

/** Không được xem Goals (OGS-267: chỉ CEO) → làn theo goal không dùng được → theo sản phẩm. */
export function effectiveLaneMode(mode: RoadmapLaneMode, canViewGoals: boolean): RoadmapLaneMode {
  return canViewGoals ? mode : "product";
}

/** Query string mới sau khi vá kiểu xem (giữ mọi tham số khác). Đổi thu phóng → bỏ ?from= (mốc theo tháng / quý khác nhau). */
export function roadmapViewSearch(currentSearch: string, patch: Partial<RoadmapViewState>): string {
  const params = new URLSearchParams(currentSearch);
  const current = parseRoadmapView(params);
  const next = { ...current, ...patch };
  if (patch.zoom !== undefined && patch.zoom !== current.zoom && patch.from === undefined) next.from = null;
  const put = (key: string, value: string | null) => {
    if (value) params.set(key, value);
    else params.delete(key);
  };
  put(VIEW_PARAMS.view, next.view === "board" ? "board" : null);
  put(VIEW_PARAMS.zoom, next.zoom === "quarter" ? "quarter" : null);
  put(VIEW_PARAMS.from, next.from === null ? null : monthKey(next.from));
  put(VIEW_PARAMS.lanes, next.lanes === "product" ? "product" : null);
  const query = params.toString();
  return query ? `?${query}` : "";
}
