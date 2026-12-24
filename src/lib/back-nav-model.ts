// Nút "← Quay lại" dùng chung (OGS-241, mở rộng nút của OGS-63) — luật THUẦN, có test (back-nav-model.test.ts). Dùng ở
// src/components/back-button.tsx (nút ở hàng breadcrumb đầu trang + nút cuối trang của khung MainContent).
//  - isSubPage: trang nào có nút. Mọi trang KHÔNG phải trang gốc của menu: trang có đường dẫn riêng dưới 1 mục menu (/hr/org,
//    /commerce/ads…), màn chi tiết, màn tạo / sửa, và danh sách mở từ thẻ của Tổng quan CEO (/ceo?tab=ops&card=…). Đổi tab trong cùng
//    1 trang (?tab=… của /ceo, /data-hub, /finance…) KHÔNG tính là trang con.
//  - backFallbacks: mở thẳng bằng link (trong phiên chưa có trang trước) → các trang cha theo breadcrumb, gần nhất trước, cuối cùng là
//    Trang chủ. Máy chủ chọn trang đầu tiên người xem được vào (src/actions/back-nav.ts — spec mục 8).
//  - Có trang trước trong phiên → quay lại đúng trang đó (gồm bộ lọc, tab, thẻ trên URL) — backAction của nav-trail-model.ts.

import { CEO_PATH, ceoCrumbSteps, isCeoCardList } from "@/lib/ceo/ceo-overview-model";
import { HUB_TABS, hubTabHref, type HubTab } from "@/lib/company-hub/hub-model";

export const HOME_PATH = "/";

/** Trang gốc của menu có đường dẫn 2 cấp (trang 1 cấp như /finance, /goals luôn là trang gốc). */
const ROOT_PATHS: ReadonlySet<string> = new Set([
  "/overview/home",
  "/overview/finance",
  "/overview/people",
  "/hr/employees",
  "/users/agents",
  "/agents/live",
]);

/** Trang của 1 space ở cấp mục (/spaces/<id>/<mục>) mà vẫn là trang con: Cài đặt không gian, kết quả tìm kiếm. */
const SPACE_SUB_SECTIONS: ReadonlySet<string> = new Set(["settings", "search"]);

/** Cấp đường dẫn không có trang riêng → bỏ qua, lấy cấp trên nữa. */
const NO_PAGE: readonly RegExp[] = [
  /^\/spaces\/[^/]+\/work-items$/,
  /^\/spaces\/[^/]+\/customers\/[^/]+\/brands$/,
  /^\/test-cases\/files$/,
  /^\/agents$/,
  /^\/products\/[^/]+$/,
];

/** Cấp đường dẫn không có trang riêng nhưng có danh sách tương ứng ở 1 tab (hợp đồng / hóa đơn / phụ lục của Finance, tab Company Hub). */
function parentOverride(path: string): string | null {
  const finance = /^\/finance\/(contracts|invoices|annexes)$/.exec(path);
  if (finance) return `/finance?tab=revenue&sub=${finance[1]}`;
  const hub = /^\/company-hub\/([^/]+)$/.exec(path);
  if (hub && (HUB_TABS as readonly string[]).includes(hub[1])) return hubTabHref(hub[1] as HubTab);
  return null;
}

function normalize(pathname: string): string {
  const path = pathname.split(/[?#]/, 1)[0] || HOME_PATH;
  return path.length > 1 ? path.replace(/\/+$/, "") || HOME_PATH : path;
}

function isChat(path: string): boolean {
  return path === "/chat" || path.startsWith("/chat/");
}

/** Trang đang mở có nút Quay lại không. `search` = chuỗi query (không có "?"). Chat có khung riêng → không có nút. */
export function isSubPage(pathname: string, search = ""): boolean {
  const path = normalize(pathname);
  if (path === HOME_PATH || isChat(path)) return false;
  if (path === CEO_PATH) return isCeoCardList(path, new URLSearchParams(search));
  if (ROOT_PATHS.has(path)) return false;
  const segs = path.split("/").filter(Boolean);
  if (segs[0] === "spaces") {
    if (segs.length === 1) return false;
    if (segs[1] === "new") return true;
    if (segs.length === 2) return false;
    if (segs.length === 3) return SPACE_SUB_SECTIONS.has(segs[2]);
    return true;
  }
  return segs.length >= 2;
}

/**
 * Trang cha theo breadcrumb (gần nhất trước, cuối cùng Trang chủ) — dùng khi mở thẳng bằng link. Danh sách thẻ CEO → tab Điều hành
 * (giữ tháng + trạng thái HĐ trên URL) → Tổng quan CEO.
 * `contextParents`: cấp cha breadcrumb đang hiện khác URL (dự án / task mở với ?from=<khách> → Dự án, Khách — gần nhất trước) → ưu
 * tiên trước các cấp theo URL.
 */
export function backFallbacks(pathname: string, search = "", contextParents: readonly string[] = []): string[] {
  const path = normalize(pathname);
  const out: string[] = contextParents.filter(isSafeInternalPath);
  if (path === CEO_PATH) {
    const tab = ceoCrumbSteps(Object.fromEntries(new URLSearchParams(search))).find((s) => s.kind === "tab");
    if (tab?.kind === "tab") out.push(tab.href);
    out.push(CEO_PATH);
  } else {
    const segs = path.split("/").filter(Boolean);
    for (let i = segs.length - 1; i >= 1; i -= 1) {
      const candidate = `/${segs.slice(0, i).join("/")}`;
      const override = parentOverride(candidate);
      if (override) out.push(override);
      else if (!NO_PAGE.some((re) => re.test(candidate))) out.push(candidate);
    }
  }
  out.push(HOME_PATH);
  return [...new Set(out)];
}

/** Tối đa số trang cha gửi máy chủ kiểm quyền (đường dẫn sâu nhất ~6 cấp + Trang chủ). */
export const MAX_BACK_CANDIDATES = 8;
const MAX_PATH_LENGTH = 300;

/** Đường dẫn nội bộ hợp lệ để chuyển tới: bắt đầu bằng 1 dấu "/", không phải link ngoài ("//…"), không khoảng trắng / "\". */
export function isSafeInternalPath(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_PATH_LENGTH && /^\/(?![/\\])[^\s\\]*$/.test(value);
}

/** Lọc danh sách trang cha nhận từ trình duyệt (server action là endpoint công khai). */
export function sanitizeBackCandidates(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isSafeInternalPath).slice(0, MAX_BACK_CANDIDATES);
}
