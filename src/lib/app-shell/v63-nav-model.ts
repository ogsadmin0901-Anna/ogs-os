import type { PermissionKey } from "@/lib/rbac/catalog";
import type { V63Role } from "@/lib/rbac/v63-model";
import { SYSTEM_CEO_ONLY_PREFIXES } from "@/lib/data-hub/data-hub-ceo-model";
import { GOALS_CEO_ONLY_PREFIXES } from "@/lib/goal-ceo-model";
import { PRODUCTS_CEO_ONLY_PREFIXES } from "@/lib/products-ceo-model";
import { CALENDAR_HREF, MY_WORK_HREF, isGeneralSpace, isSpaceSettingsPath, spaceIdOfPath, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { spaceFrameOf } from "@/lib/spaces/space-frame-model";

// Menu V6.3 theo vai trò (OGS-166, spec mục 7 — Mockup V6.3, Anna 19/12). THUẦN — 1 model dùng chung cho sidebar máy tính, menu chính
// trên điện thoại (tab Trang chủ), thanh dưới và GET /me. Test: v63-nav-model.test.ts.
// Người chưa có v63_role dùng model cũ (app-nav-model.ts) — không đi qua file này.
// Mục chưa có trang thật (trang tổng quan của vai trò) trỏ tới trang tạm "Đang xây dựng"
// (src/app/(dashboard)/…/page.tsx) — trang tạm vẫn kiểm quyền ở máy chủ. Mục đã có trang trỏ tới trang có sẵn.
// OGS-194: Chấm công & OT (/attendance) đã có trang thật — bỏ cờ trang tạm.
// OGS-188: CEO Overview trỏ trang thật /ceo (6 tab — Tổng quan CEO); trang tạm /overview/ceo đã bỏ.
// OGS-183: "Kho dữ liệu" đổi tên thành "Hệ thống" (vẫn là /data-hub); "Bản đồ module & quyền" bỏ khỏi menu, thành tab "Quyền theo vai
// trò" của trang Hệ thống — link cũ /module-map chuyển sang tab đó.
// OGS-257: /data-hub (mọi tab) + /module-map chỉ vai V6.3 CEO — luật chặn kind "ceo" áp cho MỌI người (Admin không đi tắt).
// OGS-186: bỏ phân hệ Commercial Operations (gỡ khỏi menu CEO / Finance). Link cũ /commercial-ops: có clients.view → chuyển về Clients,
// không có → màn Không có quyền (luật chặn bên dưới + trang src/app/(dashboard)/commercial-ops/page.tsx).
// OGS-226 v2: vai Sales & Operation có 3 mục của menu cũ người Sale / Operation đang dùng: Vận hành thương mại (/commerce — Commerce
// Operations của OGS-80, khác Commercial Operations đã bỏ), Mục tiêu (/goals), Sản phẩm (/products).
// OGS-272: bỏ vai Sales & Operation — mục Vận hành thương mại chuyển sang menu Quản lý kinh doanh.
// OGS-267 (Anna 25/12): Goals chỉ CEO — mục Mục tiêu chỉ hiện với người được xem Goals (canViewGoals của goal-ceo-model.ts: CEO có goals.view);
// /goals chặn với MỌI người khác (luật kind "goals", kể cả Admin không có vai CEO, người dùng cũ).
// OGS-267 bổ sung (Anna 25/12 "Ẩn luôn Products"): Sản phẩm (/products) y như Goals — mục chỉ hiện với người được xem Products
// (products-ceo-model.ts: CEO có products.view), /products chặn với MỌI người khác (luật kind "products").
// OGS-294 (Anna 26/12): Lịch gộp vào Công việc — thành tab "Lịch" của trang Công việc (/calendar), bỏ mục "Lịch" khỏi menu trái và thanh
// dưới. Mọi trang /calendar (kể cả màn cũ chỉ mở bằng link) sáng mục Công việc. Thanh dưới: chỗ của Lịch thay bằng "Dự án" (giống CEO) —
// người thiếu Xem Dự án thì thanh còn 4 mục.
// OGS-384: mục "General" (space GEN, loại Đơn giản) ngay dưới Công việc / Chấm công, chỉ thành viên GEN thấy (layout truyền link space GEN;
// không có link = không là thành viên → ẩn). Không thêm vào thanh dưới (đã đủ 5 mục).
// OGS-443 (Anna 02/01): General dời khỏi nhóm Công việc — menu có Vận hành thương mại → ngay dưới mục đó; không có → cuối nhóm nghiệp vụ
// (sau Khách hàng / Tài chính / Nhân sự), trước Company Hub. Người có vai CEO (kể cả giữ thêm vai khác) không thấy mục "Trang chủ"
// (/overview/home vẫn mở được bằng đường dẫn, không đổi quyền; nút "Trang chủ" ở thanh dưới là nút mở menu — giữ nguyên).

export type V63NavKey =
  | "ceo-overview"
  | "home"
  | "finance-home"
  | "people-home"
  | "tasks"
  | "attendance"
  | "general"
  | "clients"
  | "commerce"
  | "goals"
  | "products"
  | "finance"
  | "people"
  | "data-hub"
  | "company-hub"
  | "chat"
  | "notifications"
  | "feedback";

export interface V63NavDef {
  key: V63NavKey;
  /** Link mặc định; null = không phải trang (Gửi góp ý mở hộp góp ý). Clients được layout thay bằng space CRM đầu tiên. */
  href: string | null;
  /** Cần ÍT NHẤT 1 quyền trong danh sách; [] = ai đăng nhập cũng thấy. */
  anyOf: readonly PermissionKey[];
  /** OGS-384: chỉ hiện khi layout truyền link thay (hrefOverride) — vd General chỉ có link khi người xem là thành viên space GEN. */
  needsHref?: true;
  /** Hành động thay cho link. */
  action?: "feedback";
  /** Trang tạm "Đang xây dựng". */
  placeholder?: boolean;
  /** OGS-267: chỉ người được xem Goals (CEO có goals.view — goal-ceo-model.ts), thay cho anyOf. */
  goalsViewer?: true;
  /** OGS-267 bổ sung: chỉ người được xem Products (CEO có products.view — products-ceo-model.ts), thay cho anyOf. */
  productsViewer?: true;
  /** OGS-337: chỉ người được vào CEO Command Center (CEO V6.3 có khoá ceo.radar — ceo-access-server.ts), thay cho anyOf. */
  ceoRadarViewer?: true;
}

/** Đường dẫn trang tổng quan / trang tạm. */
export const V63_HREF = {
  /** Tổng quan CEO thật (OGS-188) — trước là trang tạm /overview/ceo. */
  ceoOverview: "/ceo",
  home: "/overview/home",
  financeHome: "/overview/finance",
  peopleHome: "/overview/people",
  attendance: "/attendance",
  /** Link cũ của Commercial Operations (bỏ ở OGS-186) — chuyển về Clients. */
  commercialOps: "/commercial-ops",
  /** Link cũ của Bản đồ module (OGS-166) — nay chuyển sang tab Quyền theo vai trò (OGS-183). */
  moduleMap: "/module-map",
  /** Tab "Quyền theo vai trò" của trang Hệ thống (OGS-183). */
  roleMatrix: "/data-hub?tab=roles",
  /** OGS-416: khung People 8 tab — /hr tự chuyển về tab mặc định (Tổng quan / Nhân viên). */
  people: "/hr",
  clients: "/crm",
  notifications: "/notifications",
  commerce: "/commerce",
  goals: "/goals",
  products: "/products",
} as const;

export const V63_NAV: Readonly<Record<V63NavKey, V63NavDef>> = {
  // OGS-337: cùng luật với trang /ceo — chỉ CEO V6.3 có khoá ceo.radar (cờ ceoRadarViewer — người gọi tính bằng canUseCeoRadarUser).
  "ceo-overview": { key: "ceo-overview", href: V63_HREF.ceoOverview, anyOf: [], ceoRadarViewer: true },
  // OGS-196: trang thật (W02), không còn trang tạm — chặn vai ở chính trang (canOpenHome) + GET /api/v1/home.
  home: { key: "home", href: V63_HREF.home, anyOf: [] },
  // OGS-197: trang thật (W34) — chặn vai ở chính trang (canOpenFinanceHomeFor) + GET /api/v1/finance-home; luật đường dẫn vẫn cần Xem Finance.
  "finance-home": { key: "finance-home", href: V63_HREF.financeHome, anyOf: ["finance.view", "finance.manage"] },
  // OGS-198: trang thật (W35), không còn trang tạm — chặn vai ở chính trang + GET /api/v1/people-home (canOpenPeopleHome); luật đường
  // dẫn people.view (V63_ROUTE_RULES) vẫn giữ để chặn sớm.
  "people-home": { key: "people-home", href: V63_HREF.peopleHome, anyOf: ["people.view"] },
  tasks: { key: "tasks", href: MY_WORK_HREF, anyOf: [] },
  attendance: { key: "attendance", href: V63_HREF.attendance, anyOf: [] },
  // OGS-384: link = space GEN người xem là thành viên (generalSpaceHref); không có → ẩn mục.
  general: { key: "general", href: null, anyOf: [], needsHref: true },
  clients: { key: "clients", href: V63_HREF.clients, anyOf: ["clients.view"] },
  // OGS-226 v2 (menu Sales & Operation): cùng quyền với mục 04 / Goals / Products của menu cũ và luật chặn trang.
  commerce: { key: "commerce", href: V63_HREF.commerce, anyOf: ["commerce.view", "commerce.manage"] },
  // OGS-267: chỉ CEO có goals.view (cờ goalsViewer — người gọi tính bằng canViewGoalsUser).
  goals: { key: "goals", href: V63_HREF.goals, anyOf: [], goalsViewer: true },
  // OGS-267 bổ sung: chỉ CEO có products.view (cờ productsViewer — người gọi tính bằng canViewProductsUser).
  products: { key: "products", href: V63_HREF.products, anyOf: [], productsViewer: true },
  finance: { key: "finance", href: "/finance", anyOf: ["finance.view", "finance.manage"] },
  people: { key: "people", href: V63_HREF.people, anyOf: ["people.view"] },
  // "Hệ thống" (trước là "Kho dữ liệu" — OGS-183) = Data Hub có sẵn (OGS-83).
  "data-hub": { key: "data-hub", href: "/data-hub", anyOf: ["datahub.view"] },
  "company-hub": { key: "company-hub", href: "/company-hub", anyOf: ["companyHub.view", "companyHub.manage"] },
  chat: { key: "chat", href: "/chat", anyOf: [] },
  notifications: { key: "notifications", href: V63_HREF.notifications, anyOf: [] },
  feedback: { key: "feedback", href: null, anyOf: [], action: "feedback" },
};

// OGS-294: bỏ "calendar" — Lịch là tab trong Công việc. OGS-443: General không còn ở nhóm này (xem placeGeneral).
const COMMON_WORK: readonly V63NavKey[] = ["tasks", "attendance"];
// OGS-214: "Gửi góp ý" chuyển vào menu Account (mục Trợ giúp và Gửi góp ý → /feedback) — không còn ở menu trái.
const COMMON_TAIL: readonly V63NavKey[] = ["company-hub", "chat", "notifications"];

/**
 * Menu trái theo vai trò — mỗi mảng con là 1 nhóm (dấu · trong spec). Nhóm đầu = trang tổng quan của vai trò (vai gộp không có).
 * OGS-226 (Anna 23/12): vai gộp Tài chính & Nhân sự = đúng menu CEO, bỏ Tổng quan CEO (không có dòng Trang chủ Tài chính / Nhân sự).
 * Menu Finance riêng / People riêng giữ nguyên.
 * OGS-272 (Anna 26/12): bỏ vai Sales & Operation (menu riêng của OGS-226 v2) — Quản lý kinh doanh thêm Vận hành thương mại sau Khách
 * hàng (mục chỉ hiện khi có commerce.view / commerce.manage). Mã cũ salesops đọc thành mgr (parseV63Role).
 * OGS-443: General cuối nhóm nghiệp vụ (với Quản lý kinh doanh = ngay dưới Vận hành thương mại).
 */
export const V63_ROLE_MENU: Readonly<Record<V63Role, readonly (readonly V63NavKey[])[]>> = {
  // OGS-214: "Hệ thống" chuyển vào menu Account (Cài đặt công ty) — không còn ở menu trái của CEO.
  ceo: [["ceo-overview"], COMMON_WORK, ["clients", "finance", "people", "general"], COMMON_TAIL],
  mgr: [["home"], COMMON_WORK, ["clients", "commerce", "general"], COMMON_TAIL],
  staff: [["home"], COMMON_WORK, ["clients", "general"], COMMON_TAIL],
  fin: [["finance-home"], COMMON_WORK, ["finance", "clients", "general"], COMMON_TAIL],
  ppl: [["people-home"], COMMON_WORK, ["people", "general"], COMMON_TAIL],
  finppl: [COMMON_WORK, ["clients", "finance", "people", "general"], COMMON_TAIL],
};

/** OGS-443: mục ẩn khỏi menu trái khi tài khoản giữ vai này (kể cả giữ thêm vai khác) — CEO không thấy "Trang chủ". */
const V63_HIDDEN_FOR_ROLE: Readonly<Partial<Record<V63Role, readonly V63NavKey[]>>> = {
  ceo: ["home"],
};

/** Trang tổng quan (dòng đầu tab Home): CEO = W01, Manager / Staff = W02, Finance = W34, People = W35; vai gộp không có (null). */
export const V63_OVERVIEW: Readonly<Record<V63Role, V63NavKey | null>> = {
  ceo: "ceo-overview",
  mgr: "home",
  staff: "home",
  fin: "finance-home",
  ppl: "people-home",
  finppl: null,
};

export interface V63MenuItem {
  key: V63NavKey;
  href: string | null;
  /** Chỉ số nhóm (0 = trang tổng quan) — sidebar kẻ vạch giữa các nhóm. */
  group: number;
  action?: "feedback";
  /** Dòng đầu = trang tổng quan của vai trò. */
  overview: boolean;
}

/** Ngữ cảnh ngoài quyền của menu (luật không gói được bằng khoá quyền). */
export interface V63MenuContext {
  /** OGS-267: người xem được xem Goals (canViewGoalsUser). Không truyền = không. */
  goalsViewer?: boolean;
  /** OGS-267 bổ sung: người xem được xem Products (canViewProductsUser). Không truyền = không. */
  productsViewer?: boolean;
  /** OGS-337: người xem được vào CEO Command Center (canUseCeoRadarUser). Không truyền = không. */
  ceoRadarViewer?: boolean;
}

/** Có quyền xem mục không (has = hàm kiểm quyền thực tế đã gộp role cũ + role v63 + quyền riêng; Admin có mọi khoá). */
export function v63ItemAllowed(
  def: Pick<V63NavDef, "anyOf" | "goalsViewer" | "productsViewer" | "ceoRadarViewer">,
  has: (perm: PermissionKey) => boolean,
  ctx: V63MenuContext = {},
): boolean {
  if (def.goalsViewer && ctx.goalsViewer !== true) return false;
  if (def.productsViewer && ctx.productsViewer !== true) return false;
  if (def.ceoRadarViewer && ctx.ceoRadarViewer !== true) return false;
  return def.anyOf.length === 0 || def.anyOf.some(has);
}

/** Nhóm mục giữa (sau Công việc, trước nhóm chung cuối) của 1 vai — gồm mọi mục không phải tổng quan / chung / General. */
function middleKeys(role: V63Role): V63NavKey[] {
  const fixed = new Set<V63NavKey>([...COMMON_WORK, ...COMMON_TAIL, "general"]);
  const overview = V63_OVERVIEW[role];
  return V63_ROLE_MENU[role].flat().filter((k) => !fixed.has(k) && k !== overview);
}

/** OGS-443: General ngay dưới Vận hành thương mại (khi mục đó hiện), không thì cuối nhóm nghiệp vụ. */
function placeGeneral(middle: readonly V63NavKey[], commerceShown: boolean): V63NavKey[] {
  const at = commerceShown ? middle.indexOf("commerce") : -1;
  return at < 0 ? [...middle, "general"] : [...middle.slice(0, at + 1), "general", ...middle.slice(at + 1)];
}

export interface V63LayoutOptions {
  /** OGS-443: mục Vận hành thương mại có hiện với người xem không (quyền commerce.*). Không truyền = có. */
  commerceShown?: boolean;
}

/**
 * Bố cục menu (các nhóm key) + tập key tổng quan. 1 vai → đúng bố cục của vai (V63_ROLE_MENU). OGS-329 nhiều vai → gộp: nhóm tổng quan
 * (trang tổng quan của từng vai, theo thứ tự vai) · Công việc · các mục giữa của mọi vai (bỏ trùng, theo thứ tự vai) + General · nhóm chung.
 * OGS-443: bỏ mục ẩn theo vai (CEO → không có "Trang chủ", kể cả khi giữ thêm vai khác).
 */
export function v63MenuLayout(
  roles: readonly V63Role[],
  opts: V63LayoutOptions = {},
): { groups: (readonly V63NavKey[])[]; overviews: ReadonlySet<V63NavKey> } {
  if (roles.length === 0) return { groups: [], overviews: new Set() };
  const hidden = new Set(roles.flatMap((r) => V63_HIDDEN_FOR_ROLE[r] ?? []));
  const visible = (k: V63NavKey | null): k is V63NavKey => k !== null && !hidden.has(k);
  if (roles.length === 1) {
    const overview = V63_OVERVIEW[roles[0]];
    const groups = V63_ROLE_MENU[roles[0]].map((keys) => keys.filter(visible)).filter((keys) => keys.length > 0);
    return { groups, overviews: new Set(visible(overview) ? [overview] : []) };
  }
  const overviews = [...new Set(roles.map((r) => V63_OVERVIEW[r]).filter(visible))];
  const middle = placeGeneral([...new Set(roles.flatMap(middleKeys))].filter(visible), opts.commerceShown ?? true);
  const groups = [...(overviews.length ? [overviews] : []), COMMON_WORK, middle, COMMON_TAIL];
  return { groups, overviews: new Set(overviews) };
}

/**
 * Menu của (các) vai trò, bỏ mục người xem thiếu quyền (vd quyền bị thu riêng). `hrefOverride` thay link (Clients → space CRM đầu tiên;
 * General → space GEN — không truyền thì bỏ mục General).
 * OGS-329: nhận 1 vai hoặc danh sách vai (vai chính đứng đầu) — menu = mục của mọi vai (v63MenuLayout).
 */
export function v63Menu(
  role: V63Role | readonly V63Role[],
  has: (perm: PermissionKey) => boolean,
  hrefOverride: Partial<Record<V63NavKey, string>> = {},
  ctx: V63MenuContext = {},
): V63MenuItem[] {
  const out: V63MenuItem[] = [];
  const layout = v63MenuLayout(typeof role === "string" ? [role] : role, {
    commerceShown: v63ItemAllowed(V63_NAV.commerce, has, ctx),
  });
  layout.groups.forEach((keys, group) => {
    for (const key of keys) {
      const def = V63_NAV[key];
      if (!v63ItemAllowed(def, has, ctx)) continue;
      if (def.needsHref && !hrefOverride[key]) continue;
      out.push({
        key,
        href: hrefOverride[key] ?? def.href,
        group,
        ...(def.action && { action: def.action }),
        overview: layout.overviews.has(key),
      });
    }
  });
  return out;
}

// ---------- Thanh dưới điện thoại ----------

export type V63TabKey = "home" | "tasks" | "projects" | "clients" | "people" | "notifications";

/**
 * 5 mục theo vai trò; mục đầu (Trang chủ) là nút mở menu chính. OGS-294: "Lịch" bỏ khỏi thanh dưới — chỗ của nó thành "Dự án" (giống CEO);
 * người thiếu Xem Dự án (vd Tài chính & Nhân sự) bị lọc mục Dự án → thanh còn 4 mục.
 */
export const V63_ROLE_TABS: Readonly<Record<V63Role, readonly V63TabKey[]>> = {
  ceo: ["home", "tasks", "projects", "clients", "notifications"],
  mgr: ["home", "tasks", "projects", "clients", "notifications"],
  staff: ["home", "tasks", "projects", "clients", "notifications"],
  fin: ["home", "tasks", "projects", "clients", "notifications"],
  ppl: ["home", "tasks", "people", "projects", "notifications"],
  // OGS-226: như CEO (Trang chủ · Việc · Dự án · Khách hàng · Thông báo).
  finppl: ["home", "tasks", "projects", "clients", "notifications"],
};

const TAB_PERMS: Readonly<Record<V63TabKey, readonly PermissionKey[]>> = {
  home: [],
  tasks: [],
  projects: ["projects.view"],
  clients: ["clients.view"],
  people: ["people.view"],
  notifications: [],
};

export interface V63TabLink {
  key: V63TabKey;
  /** null = nút mở menu chính (Trang chủ). */
  href: string | null;
}

/** Thanh dưới tối đa 5 mục. */
const MAX_BOTTOM_TABS = 5;

/**
 * Key thanh dưới của (các) vai. 1 vai → đúng danh sách cũ. OGS-329 nhiều vai → mục của vai chính, rồi thêm mục của vai khác (chèn trước
 * Thông báo); `allowed` lọc quyền trước khi cắt còn tối đa 5 mục (Trang chủ + Thông báo luôn giữ).
 */
export function v63TabKeys(roles: readonly V63Role[], allowed: (key: V63TabKey) => boolean = () => true): V63TabKey[] {
  if (roles.length === 0) return [];
  if (roles.length === 1) return V63_ROLE_TABS[roles[0]].filter(allowed);
  const merged = [...new Set(roles.flatMap((r) => V63_ROLE_TABS[r]))].filter((k) => k !== "notifications" && allowed(k));
  const tail: V63TabKey[] = allowed("notifications") ? ["notifications"] : [];
  return [...merged.slice(0, MAX_BOTTOM_TABS - tail.length), ...tail];
}

/** Mục thanh dưới + link (projects / clients theo space người xem có — layout truyền vào). Thiếu quyền → bỏ mục. */
export function v63BottomTabs(
  role: V63Role | readonly V63Role[],
  has: (perm: PermissionKey) => boolean,
  links: { projects: string; clients: string },
): V63TabLink[] {
  const href: Record<V63TabKey, string | null> = {
    home: null,
    tasks: MY_WORK_HREF,
    projects: links.projects,
    clients: links.clients,
    people: V63_HREF.people,
    notifications: V63_HREF.notifications,
  };
  const allowed = (key: V63TabKey) => TAB_PERMS[key].length === 0 || TAB_PERMS[key].some(has);
  return v63TabKeys(typeof role === "string" ? [role] : role, allowed).map((key) => ({ key, href: href[key] }));
}

// ---------- Mục đang mở ----------

/** Trang chỉ có ở space CRM (khi chưa biết loại space). */
const CRM_SECTIONS = new Set(["customers", "customer-kanban", "pipeline", "campaigns", "sheets"]);

function startsWith(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * Đường dẫn thuộc khu Clients (/crm, mọi trang của space Clients trừ cài đặt space — OGS-238). OGS-381: space FIN / space CRM trung tính
 * (loại CRM nhưng khác Clients) không thuộc khu Clients.
 */
export function isClientsPath(pathname: string, spaces: readonly ShellSpace[]): boolean {
  if (startsWith(pathname, "/crm")) return true;
  // OGS-238: cài đặt space thuộc Hệ thống → Không gian, kể cả space CRM.
  if (isSpaceSettingsPath(pathname)) return false;
  const spaceId = spaceIdOfPath(pathname);
  if (!spaceId) return false;
  const space = spaces.find((s) => s.id === spaceId);
  if (space?.type) return space.type === "CRM" && spaceFrameOf(space) === "clients";
  const section = /^\/spaces\/[^/]+\/([^/?#]+)/.exec(pathname)?.[1];
  return !!section && CRM_SECTIONS.has(section);
}

const PREFIX_KEYS: readonly (readonly [string, V63NavKey])[] = [
  [V63_HREF.ceoOverview, "ceo-overview"],
  [V63_HREF.home, "home"],
  [V63_HREF.financeHome, "finance-home"],
  [V63_HREF.peopleHome, "people-home"],
  [V63_HREF.attendance, "attendance"],
  ["/finance", "finance"],
  ["/hr", "people"],
  ["/data-hub", "data-hub"],
  ["/company-hub", "company-hub"],
  ["/chat", "chat"],
  ["/notifications", "notifications"],
  [V63_HREF.commerce, "commerce"],
  [V63_HREF.goals, "goals"],
  [V63_HREF.products, "products"],
  // Link cũ của Bản đồ module (đang chuyển sang tab Quyền theo vai trò) → mục Hệ thống.
  [V63_HREF.moduleMap, "data-hub"],
];

/**
 * Mục menu V6.3 đang mở theo URL (null = trang ngoài menu: Hồ sơ…). OGS-294: mọi trang /calendar (Việc của tôi, tab Lịch, màn cũ chỉ mở
 * bằng link) → Công việc. `search` giữ cho người gọi (không còn dùng để tách Việc / Lịch).
 */
export function activeV63NavKey(pathname: string, _search: string, spaces: readonly ShellSpace[]): V63NavKey | null {
  if (pathname === "/") return "tasks";
  if (startsWith(pathname, CALENDAR_HREF)) return "tasks";
  if (isSpaceSettingsPath(pathname)) return "data-hub";
  // OGS-381: trang của space FIN (chi tiết việc FIN) nằm trong mục Báo cáo & Tài chính.
  const spaceId = spaceIdOfPath(pathname);
  const space = spaceId ? spaces.find((s) => s.id === spaceId) : undefined;
  if (spaceFrameOf(space) === "finance") return "finance";
  // OGS-384: mọi trang của space General (Bảng, Danh sách, chi tiết việc) → mục General.
  if (isGeneralSpace(space)) return "general";
  if (isClientsPath(pathname, spaces)) return "clients";
  for (const [base, key] of PREFIX_KEYS) if (startsWith(pathname, base)) return key;
  return null;
}

/** Trang danh sách / hồ sơ khách — mục "Khách hàng" của thanh dưới chỉ sáng ở đây (như thanh dưới cũ). */
const CUSTOMER_PAGE = /^\/spaces\/[^/]+\/customers(\/|$)/;

/**
 * Mục thanh dưới đang sáng. `projectsActive` = trang thuộc khu Dự án (layout tính bằng activeAppNavKey cũ). Trang chủ sáng khi menu
 * chính đang mở hoặc không mục nào khác sáng.
 */
export function activeV63Tab(
  tabs: readonly V63TabLink[],
  pathname: string,
  search: string,
  spaces: readonly ShellSpace[],
  projectsActive: boolean,
  menuOpen: boolean,
): V63TabKey {
  if (menuOpen) return "home";
  const nav = activeV63NavKey(pathname, search, spaces);
  const on: Record<V63TabKey, boolean> = {
    home: false,
    tasks: nav === "tasks",
    projects: projectsActive,
    clients: nav === "clients" && (CUSTOMER_PAGE.test(pathname) || startsWith(pathname, "/crm")),
    people: nav === "people",
    notifications: nav === "notifications",
  };
  return tabs.find((t) => t.key !== "home" && on[t.key])?.key ?? "home";
}

// ---------- Chặn link ngoài quyền (máy chủ) ----------

/**
 * Luật chặn theo đường dẫn. scope "all" = trang mới của V6.3 (trang tạm) — kiểm với MỌI người (Admin qua bypass); "v63" = trang có sẵn
 * — chỉ chặn bằng màn Không có quyền với người có v63_role (người dùng cũ giữ cách chặn cũ — AC7).
 */
export type V63RouteGate =
  | { kind: "perm"; anyOf: readonly PermissionKey[]; scope: "all" | "v63" }
  /** Hồ sơ nhân viên: của chính mình luôn mở được (như /profile); người khác cần quyền People. */
  | { kind: "employee"; employeeId: string; anyOf: readonly PermissionKey[] }
  /** Trang trong 1 space: không tồn tại → chặn; loại Dự án → projects.view; CRM → clients.view (chỉ người có v63_role). */
  | { kind: "space"; spaceId: string }
  /** OGS-257 — Cài đặt công ty (/data-hub, /module-map): chỉ vai V6.3 CEO, áp cho MỌI người (Admin, quyền riêng, người dùng cũ đều chặn). */
  | { kind: "ceo" }
  /** OGS-267 — Goals (/goals, /goals/[id]): chỉ người được xem Goals (CEO có goals.view), áp cho MỌI người. */
  | { kind: "goals" }
  /** OGS-267 bổ sung — Products (/products, /products/[id]/edit): chỉ người được xem Products (CEO có products.view), áp cho MỌI người. */
  | { kind: "products" };

export const V63_ROUTE_RULES: readonly (readonly [prefix: string, anyOf: readonly PermissionKey[], scope: "all" | "v63"])[] = [
  [V63_HREF.financeHome, ["finance.view", "finance.manage"], "all"],
  [V63_HREF.peopleHome, ["people.view"], "all"],
  // Link cũ (OGS-186): chỉ ai có clients.view mới qua (trang chuyển về Clients) — mọi người, kể cả người dùng cũ.
  [V63_HREF.commercialOps, ["clients.view"], "all"],
  // OGS-201: /finance chặn với MỌI người thiếu quyền Finance (kể cả vai cũ như HR) — trang + mọi trang con (hợp đồng, hóa đơn, phụ lục).
  ["/finance", ["finance.view", "finance.manage"], "all"],
  ["/hr", ["people.view"], "v63"],
  ["/crm", ["clients.view"], "v63"],
  // OGS-188: chặn sớm người có vai V6.3 thiếu quyền khu /ceo khi chuyển trang trong app. OGS-337: trang /ceo (7 tab) tự trả 403 với MỌI
  // người không phải CEO V6.3 có khoá ceo.radar (canUseCeoRadar); luật này giữ nguyên cho trang con ngoài 7 tab (/ceo/process-templates).
  ["/ceo", ["ceo.overview", "ceo.view"], "v63"],
  ["/commerce", ["commerce.view", "commerce.manage"], "v63"],
  ["/all-work", ["work_items.view_all"], "v63"],
  ["/projects", ["projects.view"], "v63"],
  ["/company-hub", ["companyHub.view", "companyHub.manage"], "v63"],
  ["/users", ["users.view"], "v63"],
  ["/roles", ["roles.view"], "v63"],
];

const EMPLOYEE_PATH = /^\/hr\/employees\/([^/?#]+)/;

/** Luật chặn của 1 đường dẫn (null = không chặn theo đường dẫn — trang tự kiểm như cũ). */
export function v63RouteGate(pathname: string): V63RouteGate | null {
  // Bỏ ?query / #hash nếu có (middleware chỉ gắn đường dẫn, nhưng hàm nhận cả URL đầy đủ).
  const path = pathname.split(/[?#]/, 1)[0];
  const employee = EMPLOYEE_PATH.exec(path);
  if (employee) return { kind: "employee", employeeId: employee[1], anyOf: ["people.view"] };
  const spaceId = spaceIdOfPath(path);
  if (spaceId) return { kind: "space", spaceId };
  if (SYSTEM_CEO_ONLY_PREFIXES.some((prefix) => startsWith(path, prefix))) return { kind: "ceo" };
  if (GOALS_CEO_ONLY_PREFIXES.some((prefix) => startsWith(path, prefix))) return { kind: "goals" };
  if (PRODUCTS_CEO_ONLY_PREFIXES.some((prefix) => startsWith(path, prefix))) return { kind: "products" };
  for (const [prefix, anyOf, scope] of V63_ROUTE_RULES) if (startsWith(path, prefix)) return { kind: "perm", anyOf, scope };
  return null;
}

export interface V63GateContext {
  /** Người xem có v63_role. */
  isV63: boolean;
  /** OGS-257: người thật có vai V6.3 CEO (isSystemCeo). Không truyền = không phải CEO. */
  isCeo?: boolean;
  /** OGS-267: người được xem Goals (canViewGoalsUser). Không truyền = không. */
  goalsViewer?: boolean;
  /** OGS-267 bổ sung: người được xem Products (canViewProductsUser). Không truyền = không. */
  productsViewer?: boolean;
  has: (perm: PermissionKey) => boolean;
  /** kind "employee": hồ sơ là của chính người xem. */
  selfEmployee?: boolean;
  /** kind "space": loại space (null = không tồn tại / id lạ). */
  spaceType?: string | null;
}

/** Loại space thuộc khu Dự án & Công việc (cùng PROJECT_AREA_SPACE_TYPES của OGS-146). */
const PROJECT_SPACE_TYPES = new Set(["SCRUM", "DISCOVERY"]);

/** Cho qua không. Không lộ gì: không có quyền, bản ghi không tồn tại → cùng "deny" (cùng 1 màn Không có quyền). */
export function v63GateAllows(gate: V63RouteGate, ctx: V63GateContext): boolean {
  const anyOf = (perms: readonly PermissionKey[]) => perms.some(ctx.has);
  switch (gate.kind) {
    case "perm":
      if (gate.scope === "v63" && !ctx.isV63) return true;
      return anyOf(gate.anyOf);
    case "employee":
      if (!ctx.isV63 || ctx.selfEmployee) return true;
      return anyOf(gate.anyOf);
    case "ceo":
      return ctx.isCeo === true;
    case "goals":
      return ctx.goalsViewer === true;
    case "products":
      return ctx.productsViewer === true;
    case "space":
      if (!ctx.isV63) return true;
      if (!ctx.spaceType) return false;
      if (PROJECT_SPACE_TYPES.has(ctx.spaceType)) return ctx.has("projects.view");
      if (ctx.spaceType === "CRM") return ctx.has("clients.view");
      return true;
  }
}
