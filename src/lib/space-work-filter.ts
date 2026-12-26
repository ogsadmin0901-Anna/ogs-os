// OGS-284 — khu Dự án & Công việc của space loại Dự án: 4 tab (Dự án > Lộ trình > Bảng > Danh sách) dùng CHUNG 1 bộ lọc trên URL.
// THUẦN (không React) — thanh tab, các trang chuyển hướng (link cũ) và bộ lọc Danh sách / Bảng dùng chung; test: space-work-filter.test.ts.
// - Tham số lọc chung = tham số của Danh sách (lib/backlog-filter.ts BACKLOG_FILTER_PARAMS): q, assignee, manager, product, type, version,
//   epic, stage, sprint, project, due. Lộ trình (Roadmap) đọc cùng tên q / assignee / product.
// - Chuyển tab: thanh tab mang theo các tham số chung đang có trên URL → lọc còn nguyên.
// - Link cũ: tham số của tab Dự án / Tìm kiếm cũ (?scope=, ?pic=, ?member=, ?search=…) đổi sang tham số mới; trang cũ đã ẩn
//   (Dòng thời gian, Tìm kiếm, Sprint, Bản phát hành, Khám phá) chuyển về tab mới tương ứng (spec OGS-284 G4).

import {
  ALL,
  BACKLOG_FILTER_PARAMS,
  ME,
  type BacklogFilters,
} from "@/lib/backlog-filter";

type RawParams = Record<string, string | string[] | undefined>;

/** Tên tham số URL của bộ lọc chung (thứ tự cố định). */
export const SHARED_WORK_PARAMS: readonly string[] = Object.values(BACKLOG_FILTER_PARAMS);

/** Loại space không thuộc khu Dự án & Công việc (giữ nguyên bộ tab / trang cũ). */
const NON_PROJECT_TYPES = new Set(["CRM", "HR_FIN"]);

/** Space loại Dự án (Scrum và các loại không phải CRM / HR & FIN) — áp bộ tab + lọc chung của OGS-284. */
export function isProjectSpaceType(type: string | null | undefined): boolean {
  return !!type && !NON_PROJECT_TYPES.has(type);
}

function first(raw: string | string[] | undefined): string {
  return (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
}

function toSearchParams(params: RawParams | URLSearchParams | string): URLSearchParams {
  if (typeof params === "string" || params instanceof URLSearchParams) return new URLSearchParams(params);
  const out = new URLSearchParams();
  for (const [key, raw] of Object.entries(params)) {
    const value = first(raw);
    if (value) out.set(key, value);
  }
  return out;
}

/** Chỉ giữ tham số lọc chung (giá trị khác rỗng), theo thứ tự SHARED_WORK_PARAMS. */
export function pickSharedParams(params: RawParams | URLSearchParams | string): URLSearchParams {
  const source = toSearchParams(params);
  const out = new URLSearchParams();
  for (const key of SHARED_WORK_PARAMS) {
    const value = source.get(key)?.trim();
    if (value) out.set(key, value);
  }
  return out;
}

/** Gắn tham số lọc chung của URL đang xem vào đường dẫn tab (`href` không có "?"). */
export function withSharedParams(href: string, currentSearch: RawParams | URLSearchParams | string): string {
  const shared = pickSharedParams(currentSearch).toString();
  return shared ? `${href}?${shared}` : href;
}

function spaceBase(spaceId: string): string {
  return `/spaces/${encodeURIComponent(spaceId)}`;
}

function hrefOf(path: string, params: URLSearchParams): string {
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

// ───────────────────────── Link cũ: tham số cũ → tham số mới ─────────────────────────

/** Tham số cũ của tab Dự án (?scope=&pic=&member=&customer=&service=&groupBy=) / Tìm kiếm (?search=, ?query=) — không còn dùng ở Lộ trình / Bảng / Danh sách. */
export const LEGACY_WORK_PARAMS = ["scope", "pic", "member", "customer", "service", "groupBy", "search", "query"] as const;

/**
 * Đổi tham số cũ sang tham số chung (link đã chia sẻ trước OGS-284). Trả null khi URL không có tham số cũ nào (không cần đổi).
 * - ?scope=mine|me → Của tôi (?manager=me) nếu link chưa lọc Người phụ trách; ?scope=all → bỏ.
 * - ?pic= (PIC) → ?assignee= (PIC của việc) nếu link chưa có ?assignee=; ?member= (người tham gia) → ?assignee= khi chưa có cả hai.
 * - ?search= / ?query= → ?q= (giữ chữ đang tìm) nếu chưa có ?q=.
 * - ?customer= / ?service= / ?groupBy= (chỉ có nghĩa ở danh sách dự án cũ) → bỏ.
 */
export function normalizeLegacyWorkParams(params: RawParams | URLSearchParams | string): URLSearchParams | null {
  const source = toSearchParams(params);
  if (!LEGACY_WORK_PARAMS.some((key) => source.has(key))) return null;
  const out = new URLSearchParams(source);
  const get = (key: string) => source.get(key)?.trim() ?? "";
  const setIfEmpty = (key: string, value: string) => {
    if (value && !out.get(key)?.trim()) out.set(key, value);
  };
  const scope = get("scope").toLowerCase();
  if (scope === "mine" || scope === ME) setIfEmpty(BACKLOG_FILTER_PARAMS.managers, ME);
  setIfEmpty(BACKLOG_FILTER_PARAMS.assignees, get("pic") || get("member"));
  setIfEmpty(BACKLOG_FILTER_PARAMS.query, get("search") || get("query"));
  for (const key of LEGACY_WORK_PARAMS) out.delete(key);
  return out;
}

/** Đường dẫn mới khi URL của Lộ trình / Bảng / Danh sách còn tham số cũ; null = không cần chuyển. */
export function legacyWorkRedirect(pathname: string, params: RawParams | URLSearchParams | string): string | null {
  const next = normalizeLegacyWorkParams(params);
  return next ? hrefOf(pathname, next) : null;
}

// ───────────────────────── Trang cũ đã ẩn → tab mới (spec G4) ─────────────────────────

/** Danh sách (/spaces/<id>) giữ tham số lọc chung của link cũ (sau khi đổi tham số cũ) + `extra` (ghi đè). */
export function workListHref(spaceId: string, params: RawParams | URLSearchParams | string, extra: Record<string, string | null> = {}): string {
  const source = normalizeLegacyWorkParams(params) ?? toSearchParams(params);
  const out = pickSharedParams(source);
  for (const [key, value] of Object.entries(extra)) {
    if (value) out.set(key, value);
    else out.delete(key);
  }
  return hrefOf(spaceBase(spaceId), out);
}

/** Tìm kiếm cũ (/search) → Danh sách, giữ chữ đang tìm (?q= / ?query= / ?search=). */
export function searchRedirectHref(spaceId: string, params: RawParams): string {
  return workListHref(spaceId, params);
}

/** Sprint (/sprints) → Danh sách lọc sprint đang chạy (link đã có ?sprint= thì giữ; không có sprint chạy → không lọc sprint). */
export function sprintsRedirectHref(spaceId: string, params: RawParams, activeSprintId: string | null): string {
  const has = first(params[BACKLOG_FILTER_PARAMS.sprintId]);
  return workListHref(spaceId, params, has ? {} : { [BACKLOG_FILTER_PARAMS.sprintId]: activeSprintId });
}

/** Bản phát hành (/releases) → Danh sách lọc theo Phiên bản (link đã có ?version= thì giữ; không có phiên bản → không lọc). */
export function releasesRedirectHref(spaceId: string, params: RawParams, releaseId: string | null): string {
  const has = first(params[BACKLOG_FILTER_PARAMS.releaseId]);
  return workListHref(spaceId, params, has ? {} : { [BACKLOG_FILTER_PARAMS.releaseId]: releaseId });
}

/**
 * Khám phá (/discovery) → Danh sách. Link đi thẳng vào 1 mục / 1 nhóm việc của Khám phá (?state=, ?epic=, ?discussion= — từ thẻ Lộ
 * trình, panel nhóm việc, phiên trao đổi) vẫn mở trang Khám phá như cũ để quyết định đề xuất → trả null.
 */
export function discoveryRedirectHref(spaceId: string, params: RawParams): string | null {
  if (first(params.state) || first(params.epic) || first(params.discussion)) return null;
  return workListHref(spaceId, params);
}

/** Dòng thời gian (/timeline) của space Scrum → Lộ trình (/roadmap), giữ tham số lọc chung. */
export function timelineRedirectHref(spaceId: string, params: RawParams): string {
  const source = normalizeLegacyWorkParams(params) ?? toSearchParams(params);
  return hrefOf(`${spaceBase(spaceId)}/roadmap`, pickSharedParams(source));
}

/** Phiên bản mặc định khi mở link Bản phát hành cũ: phiên bản đang làm / sắp phát hành gần nhất; không có → null. */
export function pickReleaseForRedirect(
  releases: readonly { id: string; status: string; releaseDate?: Date | string | null }[],
): string | null {
  const rank = (s: string) => (s === "IN_PROGRESS" ? 0 : s === "PLANNING" ? 1 : 9);
  const time = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : Number.POSITIVE_INFINITY);
  const open = releases.filter((r) => rank(r.status) < 9);
  open.sort((a, b) => rank(a.status) - rank(b.status) || time(a.releaseDate) - time(b.releaseDate));
  return open[0]?.id ?? null;
}

// ───────────────────────── Chip Tất cả · Hôm nay · Của tôi · Trễ hạn ─────────────────────────

export const WORK_PRESETS = ["all", "today", "mine", "overdue"] as const;
export type WorkPreset = (typeof WORK_PRESETS)[number];

const isOnlyMe = (ids: readonly string[], me: string | null) => me !== null && ids.length === 1 && ids[0] === me;

/** Chip đang sáng: Hôm nay / Trễ hạn theo ?due=, Của tôi = Người phụ trách chỉ là người xem; còn lại Tất cả. */
export function activeWorkPreset(f: Pick<BacklogFilters, "due" | "managers">, me: string | null): WorkPreset {
  if (f.due === "today") return "today";
  if (f.due === "overdue") return "overdue";
  if (isOnlyMe(f.managers, me)) return "mine";
  return "all";
}

/**
 * Bấm 1 chip (chọn 1 trong 4): Hôm nay / Trễ hạn đặt ?due=, Của tôi đặt Người phụ trách = tôi; chip khác đang bật thì tắt đi.
 * Tất cả = tắt cả chip hạn lẫn Của tôi (các bộ lọc khác trong nút Lọc giữ nguyên).
 */
export function applyWorkPreset(f: BacklogFilters, preset: WorkPreset, me: string | null): BacklogFilters {
  const managers = isOnlyMe(f.managers, me) ? [] : f.managers;
  if (preset === "today" || preset === "overdue") return { ...f, due: preset, managers };
  if (preset === "mine") return { ...f, due: "", managers: me ? [me] : f.managers };
  return { ...f, due: "", managers };
}

/** Bộ lọc trong nút Lọc đang bật (không tính ô tìm và 4 chip) — số trên nút Lọc. */
export function countPanelFilters(f: BacklogFilters, me: string | null): number {
  return [
    f.assignees.length > 0,
    f.managers.length > 0 && !isOnlyMe(f.managers, me),
    f.products.length > 0,
    f.workTypeId !== ALL,
    f.releaseId !== ALL,
    f.epicId !== ALL,
    f.stages.length > 0,
    f.sprintId !== ALL,
    f.projectId !== ALL,
  ].filter(Boolean).length;
}

// ───────────────────────── Nhóm theo dự án ─────────────────────────

export const NO_PROJECT_GROUP = "__none";

export interface ProjectGroup<T> {
  /** projectId | NO_PROJECT_GROUP. */
  id: string;
  name: string | null;
  items: T[];
}

/**
 * Nhóm việc theo dự án (qua Epic cha), thứ tự nhóm = thứ tự dự án. Việc chưa thuộc dự án → nhóm "Chưa có dự án" (name null) ở CUỐI;
 * nhóm này không hiện khi đang lọc theo 1 dự án (`filteringProject`) — spec G5.
 */
export function groupWorkByProject<T extends { parent: { id: string } | null }>(
  items: readonly T[],
  projects: readonly { id: string; name: string; epicIds: readonly string[] }[],
  filteringProject = false,
): ProjectGroup<T>[] {
  const projectOf = new Map<string, string>();
  for (const p of projects) for (const id of p.epicIds) if (!projectOf.has(id)) projectOf.set(id, p.id);
  const buckets = new Map<string, T[]>();
  const none: T[] = [];
  for (const item of items) {
    const pid = item.parent ? projectOf.get(item.parent.id) : undefined;
    if (pid) {
      const list = buckets.get(pid) ?? [];
      list.push(item);
      buckets.set(pid, list);
    } else none.push(item);
  }
  const groups: ProjectGroup<T>[] = [];
  for (const p of projects) {
    const list = buckets.get(p.id);
    if (list) groups.push({ id: p.id, name: p.name, items: list });
  }
  if (none.length > 0 && !filteringProject) groups.push({ id: NO_PROJECT_GROUP, name: null, items: none });
  return groups;
}

/** epicId → projectId (Epic thuộc nhiều dự án → dự án đứng trước). */
export function projectOfEpicMap(projects: readonly { id: string; epicIds: readonly string[] }[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const p of projects) for (const id of p.epicIds) if (!map.has(id)) map.set(id, p.id);
  return map;
}

// ───────────────────────── Lộ trình của space không phải Scrum (trang Dòng thời gian cũ) ─────────────────────────

/** Bộ lọc của trang Dòng thời gian ("all" = không lọc; mỗi ô chọn 1 giá trị). */
export interface TimelineShareFilters {
  search: string;
  epic: string;
  /** "all" | userId | "none" (chưa giao). */
  assignee: string;
  product: string;
  workType: string;
}

const firstOfList = (value: string | null): string => (value ?? "").split(",").map((v) => v.trim()).find(Boolean) ?? "";

/** URL (tham số lọc chung) → bộ lọc trang Dòng thời gian. Danh sách nhiều giá trị (vd ?assignee=a,b) → lấy giá trị đầu; `me` → người xem. */
export function timelineFiltersFromSearch(search: string | URLSearchParams, me: string | null): TimelineShareFilters {
  const p = new URLSearchParams(search);
  const person = firstOfList(p.get(BACKLOG_FILTER_PARAMS.assignees));
  const assignee = person === ME ? me : person;
  return {
    search: p.get(BACKLOG_FILTER_PARAMS.query)?.trim() ?? "",
    epic: p.get(BACKLOG_FILTER_PARAMS.epicId)?.trim() || ALL,
    assignee: assignee || ALL,
    product: firstOfList(p.get(BACKLOG_FILTER_PARAMS.products)) || ALL,
    workType: p.get(BACKLOG_FILTER_PARAMS.workTypeId)?.trim() || ALL,
  };
}

/**
 * Bộ lọc trang Dòng thời gian → query string mới (giữ tham số khác). Trả "" hoặc "?…".
 * Ô nào có giá trị bằng đúng cái đọc được từ URL hiện tại (vd ?assignee=a,b → ô PIC = a) thì GIỮ NGUYÊN tham số đó — không thu
 * danh sách nhiều giá trị (của Danh sách / Bảng) về 1 giá trị khi người dùng chưa đổi ô ấy (review OGS-284).
 */
export function timelineFiltersToSearch(currentSearch: string, f: TimelineShareFilters, me: string | null): string {
  const p = new URLSearchParams(currentSearch);
  const fromUrl = timelineFiltersFromSearch(p, me);
  let changed = false;
  const put = (field: keyof TimelineShareFilters, key: string, value: string) => {
    if (fromUrl[field] === f[field]) return;
    changed = true;
    if (value && value !== ALL) p.set(key, value);
    else p.delete(key);
  };
  put("search", BACKLOG_FILTER_PARAMS.query, f.search.trim());
  put("epic", BACKLOG_FILTER_PARAMS.epicId, f.epic);
  put("assignee", BACKLOG_FILTER_PARAMS.assignees, me !== null && f.assignee === me ? ME : f.assignee);
  put("product", BACKLOG_FILTER_PARAMS.products, f.product);
  put("workType", BACKLOG_FILTER_PARAMS.workTypeId, f.workType);
  // Không ô nào đổi → trả nguyên chuỗi đang có (không mã hoá lại dấu phẩy) để trang khỏi ghi URL.
  if (!changed) return currentSearch && currentSearch !== "?" ? (currentSearch.startsWith("?") ? currentSearch : `?${currentSearch}`) : "";
  const next = p.toString();
  return next ? `?${next}` : "";
}
