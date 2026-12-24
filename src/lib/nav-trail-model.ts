// Đường đi thật của người dùng trong phiên (OGS-63 phần C) — luật THUẦN, có test (nav-trail-model.test.ts). Dùng ở breadcrumb
// (src/components/breadcrumb.tsx): cấp "danh sách" trỏ về đúng URL đã lọc + nhãn ngắn ("Khách hàng · Có deal mở"), nút Quay lại
// (có trang trước trong ứng dụng → quay lại, mở bằng link trực tiếp → danh sách mặc định), giữ vị trí cuộn khi Back.
// Chỉ sống trong bộ nhớ trang (không lưu xuống máy). URL danh sách được nhớ chỉ giữ tham số lọc của danh sách đó (mã + giá trị).

import { CUSTOMER_LIST_KEYS, customerListFilterLabel } from "@/lib/crm/customer-list-query";
import { PROJECT_LIST_KEYS, projectListFilterLabel } from "@/lib/projects/list-view";
import { CEO_URL_KEYS, ceoListFilterLabel, isCeoCardList } from "@/lib/ceo/ceo-overview-model";

export interface ListRoute {
  id: string;
  /** Nhãn của cấp danh sách trên breadcrumb. */
  label: string;
  match(pathname: string, params: URLSearchParams): boolean;
  /** Nhãn ngắn của bộ lọc (vd "Quá hạn"); null = không lọc. */
  filterLabel(params: URLSearchParams): string | null;
  /** Tham số được giữ khi nhớ URL danh sách — tham số khác bỏ (không mang dữ liệu lạ đi). */
  keys: readonly string[];
}

const MY_WORK_KEYS = ["view", "group"] as const;

export const LIST_ROUTES: readonly ListRoute[] = [
  {
    id: "crm-customers",
    label: "Khách hàng",
    match: (pathname) => /^\/spaces\/[^/]+\/customers\/?$/.test(pathname),
    filterLabel: customerListFilterLabel,
    keys: CUSTOMER_LIST_KEYS,
  },
  {
    id: "projects",
    label: "Dự án",
    match: (pathname) => /^\/spaces\/[^/]+\/projects\/?$/.test(pathname),
    filterLabel: projectListFilterLabel,
    keys: PROJECT_LIST_KEYS,
  },
  {
    // Việc của tôi = tab ?view=tasks của Calendar (trang /my-tasks cũ chuyển hướng tới đây).
    id: "my-work",
    label: "Việc của tôi",
    match: (pathname, params) => pathname === "/calendar" && params.get("view") === "tasks",
    filterLabel: (params) => (params.get("group") === "space" ? "Theo space" : null),
    keys: MY_WORK_KEYS,
  },
  {
    // Danh sách gốc mở từ 1 thẻ của tab Điều hành (OGS-190 — /ceo?tab=ops&card=…): mở hợp đồng / hóa đơn từ đây → breadcrumb quay lại
    // đúng tháng, trạng thái HĐ, thẻ.
    id: "ceo-list",
    label: "Tổng quan CEO",
    match: (pathname, params) => isCeoCardList(pathname, params),
    filterLabel: ceoListFilterLabel,
    keys: CEO_URL_KEYS,
  },
];

export interface ParsedUrl {
  pathname: string;
  params: URLSearchParams;
}

export function parseUrl(url: string): ParsedUrl {
  const q = url.indexOf("?");
  const pathname = (q < 0 ? url : url.slice(0, q)).split("#")[0] || "/";
  const search = q < 0 ? "" : url.slice(q + 1).split("#")[0];
  return { pathname, params: new URLSearchParams(search) };
}

export function matchListRoute(url: string): ListRoute | null {
  const { pathname, params } = parseUrl(url);
  return LIST_ROUTES.find((r) => r.match(pathname, params)) ?? null;
}

/** URL danh sách chỉ với tham số lọc của nó (AC5: không mang tên, SĐT, email, số tiền hay tham số lạ). */
export function listUrl(route: ListRoute, url: string): string {
  const { pathname, params } = parseUrl(url);
  const kept = new URLSearchParams();
  for (const [key, value] of params) if (route.keys.includes(key)) kept.append(key, value);
  const qs = kept.toString().replace(/%2C/gi, ",");
  return qs ? `${pathname}?${qs}` : pathname;
}

/** "Khách hàng · Có deal mở" — nhãn cấp danh sách trên breadcrumb. */
export function listCrumbLabel(route: ListRoute, url: string): string {
  const extra = route.filterLabel(parseUrl(url).params);
  return extra ? `${route.label} · ${extra}` : route.label;
}

// ── Đường đi trong phiên ─────────────────────────────────────────────────────────────────────────────────────────

const MAX_STACK = 50;

export interface NavTrail {
  /** Các URL đã qua trong ứng dụng (xấp xỉ lịch sử trình duyệt của phiên này). */
  stack: readonly string[];
  /** Đường dẫn danh sách → URL đã lọc gần nhất của nó. */
  lists: Readonly<Record<string, string>>;
  /** Đường dẫn bản ghi → URL danh sách đã mở nó (người dùng đi từ danh sách đó vào). */
  origins: Readonly<Record<string, string>>;
}

export type NavMove = "first" | "push" | "pop" | "replace";

export const EMPTY_TRAIL: NavTrail = { stack: [], lists: {}, origins: {} };

const pathOf = (url: string): string => parseUrl(url).pathname;

/**
 * Ghi 1 lần đổi URL. "replace" = cùng trang đổi tham số (đổi lọc bằng replaceState); "pop" = về đúng trang trước (Back); còn lại "push".
 * Đi từ 1 danh sách sang trang khác (không phải danh sách) → nhớ danh sách đó là nơi mở trang mới.
 */
export function visitUrl(trail: NavTrail, url: string): { trail: NavTrail; move: NavMove } {
  const { stack } = trail;
  const top = stack[stack.length - 1];
  if (top === url) return { trail, move: "replace" };
  let move: NavMove;
  let nextStack: string[];
  if (!top) {
    move = "first";
    nextStack = [url];
  } else if (stack.length >= 2 && stack[stack.length - 2] === url) {
    move = "pop";
    nextStack = stack.slice(0, -1);
  } else if (pathOf(top) === pathOf(url)) {
    move = "replace";
    nextStack = [...stack.slice(0, -1), url];
  } else {
    move = "push";
    nextStack = [...stack, url].slice(-MAX_STACK);
  }

  const route = matchListRoute(url);
  const lists = route ? { ...trail.lists, [pathOf(url)]: listUrl(route, url) } : trail.lists;
  let origins = trail.origins;
  const fromRoute = top ? matchListRoute(top) : null;
  if (move === "push" && top && fromRoute && !route) origins = { ...origins, [pathOf(url)]: listUrl(fromRoute, top) };
  return { trail: { stack: nextStack, lists, origins }, move };
}

/** Nút Quay lại: có trang trước trong ứng dụng → "back"; mở bằng link trực tiếp → về `fallback` (danh sách mặc định của khu). */
export function backAction(trail: NavTrail, fallback: string): { kind: "back" } | { kind: "go"; href: string } {
  return trail.stack.length >= 2 ? { kind: "back" } : { kind: "go", href: fallback };
}

/**
 * Nút Quay lại về trang cha dự phòng (mở thẳng link — OGS-241): xoá các trang đã qua (giữ danh sách đã lọc + nơi mở) để trang cha
 * thành trang ĐẦU của phiên. Nơi gọi chuyển trang bằng router.replace (không thêm mục lịch sử). Không xoá thì lần ghé trang cha bị ghi
 * "push" → stack [con, cha] → bấm Quay lại ở trang cha lại router.back() về trang con, lặp mãi.
 */
export function restartTrail(trail: NavTrail): NavTrail {
  return { ...trail, stack: [] };
}

/** Cấp danh sách đã nhớ: URL + nhãn tiếng Việt + mã danh sách và phần bộ lọc riêng (breadcrumb dịch tên danh sách theo mã — OGS-100). */
export interface RememberedList {
  href: string;
  label: string;
  routeId: string;
  filter: string | null;
}

function remembered(route: ListRoute, url: string): RememberedList {
  return { href: url, label: listCrumbLabel(route, url), routeId: route.id, filter: route.filterLabel(parseUrl(url).params) };
}

/**
 * `currentUrl` (URL đang mở): cấp breadcrumb của CHÍNH trang đang mở chỉ mang tên danh sách đã nhớ khi URL hiện tại đúng là danh sách đó.
 * OGS-231: Việc của tôi (/calendar?view=tasks) và Lịch (/calendar) chung đường dẫn — đã ghé Việc của tôi rồi mở Lịch thì breadcrumb
 * phải ghi "Lịch", không ghi "Việc của tôi".
 */
export function rememberedList(trail: NavTrail, path: string, currentUrl?: string): RememberedList | null {
  const url = trail.lists[path];
  const route = url ? matchListRoute(url) : null;
  if (!url || !route) return null;
  if (currentUrl !== undefined && pathOf(currentUrl) === path && matchListRoute(currentUrl)?.id !== route.id) return null;
  return remembered(route, url);
}

/** Danh sách đã mở trang `path` (đi từ danh sách vào) — dùng khi danh sách không phải cấp cha theo URL (vd Việc của tôi → task). */
export function originList(trail: NavTrail, path: string): (RememberedList & { path: string }) | null {
  const url = trail.origins[path];
  const route = url ? matchListRoute(url) : null;
  return url && route ? { ...remembered(route, url), path: pathOf(url) } : null;
}

// ── Bối cảnh "từ khách" (Khách → Dự án → Task) ────────────────────────────────────────────────────────────────

/** Trang nhận ?from=<mã khách>: trang dự án hoặc task (không phải trang con). */
export function fromContextTarget(pathname: string): { kind: "project" | "workItem"; spaceId: string; id: string } | null {
  const m = /^\/spaces\/([^/]+)\/(projects|work-items)\/([^/]+)\/?$/.exec(pathname);
  if (!m) return null;
  return { kind: m[2] === "projects" ? "project" : "workItem", spaceId: m[1], id: m[3] };
}

/** ?from= hợp lệ: mã 1–40 ký tự chữ / số / gạch; sai → bỏ qua (không báo lỗi). */
export function parseFromParam(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  return /^[A-Za-z0-9_-]{1,40}$/.test(value) ? value : null;
}
