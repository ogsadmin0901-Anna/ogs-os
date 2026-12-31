// Nút "← Quay lại" dùng chung (OGS-241, mở rộng nút của OGS-63) — luật THUẦN, có test (back-nav-model.test.ts). Dùng ở
// src/components/back-button.tsx — 1 nút duy nhất ở góc trên trái, cạnh breadcrumb (Mockup V6.3).
//  - hasBackButton: MỌI trang trong khung đều có nút — kể cả trang gốc của menu (Lịch, Công việc, Tài chính…) và mọi tab (Anna
//    24/12 15:29). Chỉ "/" (chuyển thẳng sang Việc của tôi) không có.
//  - Có trang trước trong phiên → quay lại đúng trang đó (gồm bộ lọc, tab, thẻ trên URL) — backAction của nav-trail-model.ts.
//  - backFallbacks (chưa có trang trước — mở thẳng bằng link / trang đầu của phiên):
//      · trang gốc của menu + đổi tab trong cùng 1 trang (isSubPage = false) → Trang chủ;
//      · trang con (isSubPage — trang có đường dẫn riêng dưới 1 mục menu, màn chi tiết, màn tạo / sửa, danh sách mở từ thẻ của Tổng quan
//        CEO) → các trang cha theo breadcrumb, gần nhất trước, cuối cùng Trang chủ. Máy chủ chọn trang đầu tiên người xem được vào
//        (src/actions/back-nav.ts — spec mục 8).

import { CEO_PATH, ceoCrumbSteps, isCeoCardList } from "@/lib/ceo/ceo-overview-model";
import { HUB_TABS, hubTabHref, type HubTab } from "@/lib/company-hub/hub-model";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";

export const HOME_PATH = "/";

/** Trang gốc của menu có đường dẫn 2 cấp (trang 1 cấp như /finance, /goals luôn là trang gốc). */
const ROOT_PATHS: ReadonlySet<string> = new Set([
  "/overview/home",
  "/overview/finance",
  "/overview/people",
  "/hr/employees",
  // OGS-416: tab Tổng quan = trang mở đầu của khung People (như /overview/people).
  "/hr/overview",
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
  // Màn việc gọn của người làm (/my-work/<id> — OGS-242) → Việc của tôi.
  if (path === "/my-work") return MY_WORK_HREF;
  return null;
}

function normalize(pathname: string): string {
  const path = pathname.split(/[?#]/, 1)[0] || HOME_PATH;
  return path.length > 1 ? path.replace(/\/+$/, "") || HOME_PATH : path;
}

function isChat(path: string): boolean {
  return path === "/chat" || path.startsWith("/chat/");
}

/** Trang đang mở có nút Quay lại không: mọi trang trừ "/" (OGS-241 — Anna 24/12: cả trang gốc menu và mọi tab). */
export function hasBackButton(pathname: string): boolean {
  return normalize(pathname) !== HOME_PATH;
}

/**
 * Trang con (không phải trang gốc của menu / 1 tab của trang gốc) — quyết định nút về đâu khi chưa có trang trước: trang con → trang cha
 * theo breadcrumb; còn lại → Trang chủ. `search` = chuỗi query (không có "?"). Chat có khung riêng → coi như trang gốc.
 */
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
 * Trang về khi chưa có trang trước (gần nhất trước, cuối cùng Trang chủ). Trang gốc menu / tab → chỉ Trang chủ. Trang con → trang cha
 * theo breadcrumb; danh sách thẻ CEO → tab Dòng tiền & Công nợ (giữ tháng + trạng thái HĐ trên URL) → Tổng quan CEO.
 * `contextParents`: cấp cha breadcrumb đang hiện khác URL (dự án / task mở với ?from=<khách> → Dự án, Khách — gần nhất trước) → ưu
 * tiên trước các cấp theo URL.
 */
export function backFallbacks(pathname: string, search = "", contextParents: readonly string[] = []): string[] {
  const path = normalize(pathname);
  if (!isSubPage(path, search)) return [HOME_PATH];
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
