// Bộ lọc của tab Roadmap ↔ URL (THUẦN). Cùng kiểu với backlog-filter.ts: giá trị mặc định không ghi lên URL,
// danh sách bỏ trùng + tối đa 50, `me` = người đang xem (chỉ khi lọc đúng mình người xem).

import {
  ALL_PRODUCTS_KEY,
  DEFAULT_ROADMAP_FILTERS,
  DEFAULT_ROADMAP_GROUP,
  ME,
  NO_PRODUCT_KEY,
  ROADMAP_GROUPS,
  ROADMAP_PARAMS,
  type RoadmapFilters,
  type RoadmapGroup,
} from "@/lib/product-roadmap-types";

type RawParams = Record<string, string | string[] | undefined>;

const PRODUCT_KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const LIST_MAX = 50;
const QUERY_MAX = 200;
const ON = "1";
/** Tham số của bản Gantt cũ — bỏ khi ghi URL mới. */
const LEGACY_PARAMS = ["undecided", "goal", "goals", "month", "scale", "team"];

function first(raw: string | string[] | undefined): string {
  return (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
}

/** ?product= → id / NO_PRODUCT_KEY; thiếu / "all" / sai định dạng → null (= tất cả sản phẩm của space). */
export function parseProductKey(raw: string | string[] | undefined | null): string | null {
  const value = first(raw ?? undefined);
  if (value === NO_PRODUCT_KEY) return NO_PRODUCT_KEY;
  if (value === ALL_PRODUCTS_KEY) return null;
  return PRODUCT_KEY_RE.test(value) ? value : null;
}

function parseGroup(raw: string): RoadmapGroup {
  return (ROADMAP_GROUPS as readonly string[]).includes(raw) ? (raw as RoadmapGroup) : DEFAULT_ROADMAP_GROUP;
}

/** URL → bộ lọc. `me` đổi thành id người xem; id sai định dạng bị bỏ. */
export function parseRoadmapFilters(params: RawParams, currentUserId: string | null): RoadmapFilters {
  const assignees = first(params[ROADMAP_PARAMS.assignee])
    .split(",")
    .map((v) => v.trim())
    .map((v) => (v === ME ? currentUserId : v))
    .filter((v): v is string => !!v && ID_RE.test(v));
  return {
    group: parseGroup(first(params[ROADMAP_PARAMS.group])),
    assignees: [...new Set(assignees)].slice(0, LIST_MAX),
    q: first(params[ROADMAP_PARAMS.q]).slice(0, QUERY_MAX),
    showDone: first(params[ROADMAP_PARAMS.done]) === ON,
  };
}

/** Bộ lọc → query string mới (giữ ?product=). Trả "" hoặc "?…". */
export function roadmapFiltersToSearch(currentSearch: string, filters: RoadmapFilters, currentUserId: string | null): string {
  const params = new URLSearchParams(currentSearch);
  for (const key of LEGACY_PARAMS) params.delete(key);
  const put = (key: string, value: string | null) => {
    if (value) params.set(key, value);
    else params.delete(key);
  };
  const list = [...new Set(filters.assignees)].slice(0, LIST_MAX);
  const onlyMe = currentUserId !== null && list.length === 1 && list[0] === currentUserId;
  put(ROADMAP_PARAMS.group, filters.group === DEFAULT_ROADMAP_FILTERS.group ? null : filters.group);
  put(ROADMAP_PARAMS.assignee, onlyMe ? ME : list.join(","));
  put(ROADMAP_PARAMS.q, filters.q.trim().slice(0, QUERY_MAX));
  put(ROADMAP_PARAMS.done, filters.showDone ? ON : null);
  const next = params.toString();
  return next ? `?${next}` : "";
}

/** Đổi sản phẩm (ALL_PRODUCTS_KEY → bỏ ?product=): giữ nhóm / đã xong / người; bỏ tìm kiếm. */
export function roadmapProductSearch(currentSearch: string, productKey: string): string {
  const params = new URLSearchParams(currentSearch);
  for (const key of LEGACY_PARAMS) params.delete(key);
  if (productKey === ALL_PRODUCTS_KEY) params.delete(ROADMAP_PARAMS.product);
  else params.set(ROADMAP_PARAMS.product, productKey);
  params.delete(ROADMAP_PARAMS.q);
  const next = params.toString();
  return next ? `?${next}` : "";
}

/** Số bộ lọc đang bật (ngoài nhóm / sản phẩm) — cho nút "Xoá bộ lọc". */
export function countRoadmapFilters(f: RoadmapFilters): number {
  return [f.assignees.length > 0, f.q.trim() !== "", f.showDone].filter(Boolean).length;
}
