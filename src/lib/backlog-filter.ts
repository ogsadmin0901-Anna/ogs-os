import { legacyCode, matchesWorkItemQuery } from "@/lib/work-item-task-code";
// Bộ lọc Backlog của space (thuần, không React) — đọc/ghi URL + khớp từng work item.
// Các bộ lọc kết hợp theo AND; trong một bộ lọc nhiều giá trị (người phụ trách, sản phẩm) là OR.

export const ALL = "all";
/** Giá trị đặc biệt: việc chưa gán người phụ trách. */
export const NO_ASSIGNEE = "none";
/** Giá trị đặc biệt: việc không thuộc sản phẩm nào (epic không có sản phẩm / không có epic). */
export const NO_PRODUCT = "none";
/** Bí danh URL cho chính người đang xem (link "Chỉ việc của tôi" chia sẻ được). */
export const ME = "me";
/** Giá trị đặc biệt của bộ lọc Giai đoạn: việc thường không qua agent (không có giai đoạn). */
export const NO_STAGE = "none";

export interface Ref {
  id: string;
  name: string;
  /** Ảnh đại diện (nếu nguồn dữ liệu có) — chỉ để hiển thị avatar. */
  avatarUrl?: string | null;
}

export interface BacklogFilters {
  query: string;
  /** userId | NO_ASSIGNEE — rỗng = không lọc. */
  assignees: string[];
  /** Người phụ trách (managerId): userId | NO_ASSIGNEE (chưa chọn) — rỗng = không lọc. */
  managers: string[];
  /** productId | NO_PRODUCT — rỗng = không lọc. */
  products: string[];
  /** ALL | workItemTypeId */
  workTypeId: string;
  /** ALL | releaseId */
  releaseId: string;
  /** ALL | epicId */
  epicId: string;
  /** Giai đoạn (lib/work-stage-model.ts WorkStageKey) | NO_STAGE — rỗng = không lọc. */
  stages: string[];
}

export const EMPTY_BACKLOG_FILTERS: BacklogFilters = {
  query: "",
  assignees: [],
  managers: [],
  products: [],
  workTypeId: ALL,
  releaseId: ALL,
  epicId: ALL,
  stages: [],
};

/** Tên tham số URL cho từng bộ lọc (?q=&assignee=me,none&manager=me&product=a,none&type=&version=&epic=). */
export const BACKLOG_FILTER_PARAMS: Record<keyof BacklogFilters, string> = {
  query: "q",
  assignees: "assignee",
  managers: "manager",
  products: "product",
  workTypeId: "type",
  releaseId: "version",
  epicId: "epic",
  stages: "stage",
};

type RawParams = Record<string, string | string[] | undefined>;

function first(raw: string | string[] | undefined): string {
  return (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
}

function splitList(raw: string | string[] | undefined): string[] {
  const values = first(raw).split(",").map((v) => v.trim()).filter(Boolean);
  return [...new Set(values)];
}

/** Query string / URLSearchParams → dạng tham số server đọc (giá trị ĐẦU của mỗi khoá, như `searchParams` của page). */
export function paramsFromSearch(search: string | Pick<URLSearchParams, "forEach">): RawParams {
  const source = typeof search === "string" ? new URLSearchParams(search) : search;
  const out: Record<string, string> = {};
  source.forEach((value, key) => {
    if (!(key in out)) out[key] = value;
  });
  return out;
}

/** Danh sách người trên URL: `me` → id người đang xem (không biết người xem thì bỏ). */
function personList(raw: string | string[] | undefined, currentUserId: string | null): string[] {
  const ids = splitList(raw)
    .map((v) => (v === ME ? currentUserId : v))
    .filter((v): v is string => !!v);
  return [...new Set(ids)];
}

/** URL → bộ lọc. `me` được đổi thành id người đang xem. */
export function parseBacklogFilters(params: RawParams, currentUserId: string | null): BacklogFilters {
  return {
    query: first(params[BACKLOG_FILTER_PARAMS.query]),
    assignees: personList(params[BACKLOG_FILTER_PARAMS.assignees], currentUserId),
    managers: personList(params[BACKLOG_FILTER_PARAMS.managers], currentUserId),
    products: splitList(params[BACKLOG_FILTER_PARAMS.products]),
    workTypeId: first(params[BACKLOG_FILTER_PARAMS.workTypeId]) || ALL,
    releaseId: first(params[BACKLOG_FILTER_PARAMS.releaseId]) || ALL,
    epicId: first(params[BACKLOG_FILTER_PARAMS.epicId]) || ALL,
    stages: splitList(params[BACKLOG_FILTER_PARAMS.stages]),
  };
}

/** Bộ lọc → query string mới (giữ nguyên các tham số khác của URL). Trả "" hoặc "?…". */
export function backlogFiltersToSearch(currentSearch: string, filters: BacklogFilters, currentUserId: string | null): string {
  const params = new URLSearchParams(currentSearch);
  const scalar = (key: "query" | "workTypeId" | "releaseId" | "epicId", empty: string) => {
    const value = filters[key].trim();
    if (!value || value === empty) params.delete(BACKLOG_FILTER_PARAMS[key]);
    else params.set(BACKLOG_FILTER_PARAMS[key], value);
  };
  const list = (key: "assignees" | "managers" | "products" | "stages", values: string[]) => {
    if (values.length === 0) params.delete(BACKLOG_FILTER_PARAMS[key]);
    else params.set(BACKLOG_FILTER_PARAMS[key], values.join(","));
  };
  scalar("query", "");
  scalar("workTypeId", ALL);
  scalar("releaseId", ALL);
  scalar("epicId", ALL);
  // Bí danh `me` CHỈ cho đúng "Chỉ việc của tôi" (một mình người xem). Chọn nhiều người → ghi id thật: link chia sẻ phải
  // mở ra đúng những người đó, không đổi theo người mở link.
  const onlyMe = (ids: string[]) => currentUserId !== null && ids.length === 1 && ids[0] === currentUserId;
  list("assignees", onlyMe(filters.assignees) ? [ME] : filters.assignees);
  list("managers", onlyMe(filters.managers) ? [ME] : filters.managers);
  list("products", filters.products);
  list("stages", filters.stages);
  const next = params.toString();
  return next ? `?${next}` : "";
}

/**
 * OGS-283: đường dẫn cũ của tab Hằng ngày (/spaces/<id>/daily) → tab Backlog cùng space, bật sẵn lọc "Của tôi" (Người phụ trách
 * là người xem — `manager=me`, vì Hằng ngày cũ lọc theo Người phụ trách). Link cũ đã có `?manager=` (khác rỗng) thì giữ nguyên;
 * các tham số khác của link cũ (q, assignee…) cũng giữ. Trả đường dẫn đầy đủ.
 */
export function dailyRedirectHref(spaceId: string, params: RawParams): string {
  const search = new URLSearchParams();
  for (const [key, raw] of Object.entries(params)) {
    const value = first(raw);
    if (value) search.set(key, value);
  }
  if (!search.get(BACKLOG_FILTER_PARAMS.managers)) search.set(BACKLOG_FILTER_PARAMS.managers, ME);
  return `/spaces/${encodeURIComponent(spaceId)}?${search.toString()}`;
}

/**
 * Dạng chuẩn của bộ lọc trên 1 URL: chỉ các tham số lọc, thứ tự cố định, `me` / id người xem quy về một dạng — để biết
 * 2 URL có cùng bộ lọc không (bỏ qua tham số khác).
 */
export function backlogFilterKey(search: string | Pick<URLSearchParams, "forEach">, currentUserId: string | null): string {
  return backlogFiltersToSearch("", parseBacklogFilters(paramsFromSearch(search), currentUserId), currentUserId);
}

/** Số bộ lọc đang bật (mỗi loại tính 1). */
export function countActiveFilters(f: BacklogFilters): number {
  return [
    f.query.trim() !== "",
    f.assignees.length > 0,
    f.managers.length > 0,
    f.products.length > 0,
    f.workTypeId !== ALL,
    f.releaseId !== ALL,
    f.epicId !== ALL,
    f.stages.length > 0,
  ].filter(Boolean).length;
}

export interface FilterableItem {
  title: string;
  /** Mã TASK-#### + số của mã cũ KEY-n (OGS-35) — ô tìm kiếm khớp cả hai mã. */
  taskCode?: string | null;
  taskNumber?: number | null;
  assignee: { id: string } | null;
  product?: Ref | null;
  parent: { id: string; product?: Ref | null } | null;
  release: { id: string } | null;
  workItemType: { id: string; name?: string } | null;
  /** Người phụ trách của việc (managerId). Thiếu = không rõ (coi như chưa chọn). */
  manager?: { id: string } | null;
  /** Subtask (checklist) của việc — người làm / người phụ trách subtask cũng tính khi lọc theo người. */
  subtasks?: readonly { assignee: { id: string } | null; manager?: { id: string } | null }[];
  /** Giai đoạn tính ra (getWorkItems — lib/work-stage-model.ts); null / thiếu = việc thường không qua agent. */
  workStage?: { key: string } | null;
}

/**
 * Sản phẩm "thực" của một việc (owner 2026-10-30: US / Task không thuộc epic nào cũng gắn được sản phẩm):
 * - việc có gắn sản phẩm (Product trên chính việc — Story / Task / Bug / Epic) → sản phẩm đó;
 * - chưa gắn → sản phẩm của Epic cha; không có → null.
 * Cùng luật với Calendar → Theo sản phẩm (src/lib/product-week/load.ts) và sản phẩm của khối lịch (time-block-product.ts).
 */
export function effectiveProduct(item: Pick<FilterableItem, "product" | "parent">): Ref | null {
  return item.product ?? item.parent?.product ?? null;
}

/** Người "có việc" trong 1 việc khi lọc: người phụ trách việc (chưa gán → NO_ASSIGNEE) + người phụ trách các subtask. */
function assigneeKeys(item: Pick<FilterableItem, "assignee" | "subtasks">): string[] {
  const keys = [item.assignee?.id ?? NO_ASSIGNEE];
  for (const sub of item.subtasks ?? []) if (sub.assignee) keys.push(sub.assignee.id);
  return keys;
}

/** Người phụ trách khi lọc: của việc (chưa chọn → NO_ASSIGNEE) + người phụ trách riêng của các subtask. */
function managerKeys(item: Pick<FilterableItem, "manager" | "subtasks">): string[] {
  const keys = [item.manager?.id ?? NO_ASSIGNEE];
  for (const sub of item.subtasks ?? []) if (sub.manager) keys.push(sub.manager.id);
  return keys;
}

/** `spaceKey` (vd "OGS") để khớp mã cũ "OGS-35"; thiếu → chỉ khớp tên + mã TASK. */
export function matchesBacklogFilters(item: FilterableItem, f: BacklogFilters, spaceKey?: string): boolean {
  if (f.query.trim() && !matchesWorkItemQuery(item, legacyCode(spaceKey, item.taskNumber), f.query)) return false;
  if (f.epicId !== ALL && item.parent?.id !== f.epicId) return false;
  if (f.releaseId !== ALL && item.release?.id !== f.releaseId) return false;
  if (f.workTypeId !== ALL && item.workItemType?.id !== f.workTypeId) return false;
  if (f.assignees.length > 0 && !assigneeKeys(item).some((key) => f.assignees.includes(key))) return false;
  if (f.managers.length > 0 && !managerKeys(item).some((key) => f.managers.includes(key))) return false;
  if (f.products.length > 0 && !f.products.includes(effectiveProduct(item)?.id ?? NO_PRODUCT)) return false;
  if (f.stages.length > 0 && !f.stages.includes(item.workStage?.key ?? NO_STAGE)) return false;
  return true;
}

const byName = (a: Ref, b: Ref) => a.name.localeCompare(b.name, "vi");

/** Sản phẩm (thực) xuất hiện trong danh sách việc — dựng tuỳ chọn lọc. */
export function collectProducts(items: readonly Pick<FilterableItem, "product" | "parent" | "workItemType">[]): Ref[] {
  const map = new Map<string, string>();
  for (const item of items) {
    const p = effectiveProduct(item);
    if (p) map.set(p.id, p.name);
  }
  return [...map.entries()].map(([id, name]) => ({ id, name })).sort(byName);
}

/**
 * Người có thể lọc: CHỈ người đang là PIC của ít nhất 1 việc / subtask trong danh sách (thành viên không có việc nào
 * thì không hiện — owner 2026-10-23). `members` chỉ dùng bổ sung ảnh đại diện. Người đang xem đứng đầu, còn lại theo tên.
 */
export function collectAssignees(
  members: readonly Ref[],
  items: readonly { assignee: Ref | null; subtasks?: readonly { assignee: Ref | null }[] }[],
  currentUserId: string | null,
): Ref[] {
  const map = new Map<string, Ref>();
  const add = (person: Ref | null) => {
    if (!person) return;
    const prev = map.get(person.id);
    if (!prev) map.set(person.id, { id: person.id, name: person.name, avatarUrl: person.avatarUrl ?? null });
    // Nguồn trước không có ảnh (vd người đang xem dựng từ session) → lấy ảnh từ nguồn sau.
    else if (!prev.avatarUrl && person.avatarUrl) map.set(person.id, { ...prev, avatarUrl: person.avatarUrl });
  };
  for (const item of items) {
    add(item.assignee);
    for (const sub of item.subtasks ?? []) add(sub.assignee);
  }
  // Ảnh đại diện từ danh sách thành viên khi dữ liệu việc không kèm ảnh.
  for (const m of members) if (map.has(m.id)) add(m);
  const people = [...map.values()].sort(byName);
  const me = people.find((p) => p.id === currentUserId);
  return me ? [me, ...people.filter((p) => p !== me)] : people;
}

/** Người phụ trách xuất hiện trong danh sách việc (việc + subtask) — tuỳ chọn bộ lọc "Người phụ trách". Người xem đứng đầu. */
export function collectManagers(
  items: readonly { manager?: Ref | null; subtasks?: readonly { manager?: Ref | null }[] }[],
  currentUserId: string | null,
): Ref[] {
  const map = new Map<string, Ref>();
  for (const item of items) {
    for (const person of [item.manager, ...(item.subtasks ?? []).map((s) => s.manager)]) {
      if (person && !map.has(person.id)) map.set(person.id, { id: person.id, name: person.name, avatarUrl: person.avatarUrl ?? null });
    }
  }
  const people = [...map.values()].sort(byName);
  const me = people.find((p) => p.id === currentUserId);
  return me ? [me, ...people.filter((p) => p !== me)] : people;
}
