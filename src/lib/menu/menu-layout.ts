import { z } from "zod";

// Left menu tuỳ chỉnh (QMSDEV-14, docs/specs/left-menu.md). Logic thuần: dùng chung server + client, test bằng node:test.
// Bố cục = danh sách NHÓM (1 cấp), mỗi nhóm có các MỤC: built-in (trang có sẵn, theo key) hoặc link (dán URL).
// Ưu tiên: menu cá nhân → profile được gán → profile mặc định → DEFAULT trong code. Profile khoá → bỏ qua menu cá nhân.
// Quyền: mục built-in luôn lọc theo quyền `*.view` của người xem lúc render, dù bố cục có chứa nó.

/** Icon chọn được (tên lucide, kebab-case). Map sang component ở src/components/menu/menu-icon.tsx. */
export const MENU_ICON_KEYS = [
  "layout-dashboard", "list-todo", "calendar", "calendar-check", "target", "gauge", "workflow", "award",
  "chart-line", "chart-column", "activity", "users", "user-round", "shield-check", "package", "bell",
  "link", "external-link", "file-text", "folder", "star", "heart", "house", "briefcase",
  "dollar-sign", "wallet", "receipt", "credit-card", "shopping-cart", "truck", "store", "building-2",
  "phone", "mail", "message-square", "megaphone", "handshake", "bug", "clipboard-list", "book-open",
  "settings", "map", "map-pin", "globe", "sheet", "table", "database", "kanban",
  "rocket", "zap", "flag", "lightbulb", "trophy", "clock", "image", "video", "layers", "boxes", "panel-left", "network", "bot",
] as const;
export type MenuIconKey = (typeof MENU_ICON_KEYS)[number];
const ICON_SET = new Set<string>(MENU_ICON_KEYS);
export const isMenuIcon = (s: unknown): s is MenuIconKey => typeof s === "string" && ICON_SET.has(s);

/** `perm` đặc biệt: chỉ admin hệ thống (enum ADMIN / role isAdmin) thấy — không nằm trong catalog quyền nên không gán cho role khác được. */
export const ADMIN_ONLY_PERM = "system.admin";
/**
 * OGS-267: `perm` đặc biệt của mục Goals — chỉ người được xem Goals (CEO có goals.view, canViewGoalsUser) thấy. Không nằm trong catalog;
 * layout dashboard tự tính (không kiểm goals.view trực tiếp).
 */
export const GOALS_VIEWER_PERM = "goals.ceo_viewer";
/** OGS-267 bổ sung: `perm` đặc biệt của mục Product line — chỉ CEO có products.view (canViewProductsUser). Không nằm trong catalog. */
export const PRODUCTS_VIEWER_PERM = "products.ceo_viewer";
/** OGS-337: `perm` đặc biệt của mục Tổng quan CEO — chỉ CEO V6.3 có khoá ceo.radar (canUseCeoRadarUser). Không nằm trong catalog. */
export const CEO_RADAR_VIEWER_PERM = "ceo.radar_viewer";

export interface BuiltinMenuDef {
  key: string;
  href: string;
  label: string;
  icon: MenuIconKey;
  /** Quyền cần để thấy mục; null = ai cũng thấy; mảng = có ÍT NHẤT 1 quyền trong đó là thấy. */
  perm: string | readonly string[] | null;
  /** Nhóm mặc định — mục mới được thêm vào nhóm này khi bố cục đã lưu chưa có. */
  section: "main" | "admin";
}

/** Các trang có sẵn. Thêm trang mới ở đây → tự xuất hiện cuối nhóm của nó trong mọi bố cục đã lưu. */
export const BUILTIN_MENU: readonly BuiltinMenuDef[] = [
  // OGS-294: bỏ mục "Calendar" — Lịch là tab trong Công việc (/calendar). Bố cục đã lưu có mục này tự bỏ khi làm sạch (sanitizeLayout).
  // Việc Agent làm xong phần mình, đang chờ chính người xem (duyệt code / cần người / việc PO đề xuất) — ai cũng thấy, lọc trong trang.
  // OGS-267: chỉ CEO có goals.view (GOALS_VIEWER_PERM).
  { key: "goals", href: "/goals", label: "Goals", icon: "target", perm: GOALS_VIEWER_PERM, section: "main" },
  { key: "workflow", href: "/workflow", label: "Workflow", icon: "workflow", perm: null, section: "main" },
  { key: "quality", href: "/quality", label: "Quality", icon: "award", perm: "quality.view", section: "main" },
  // Agent đang làm gì (docs/superpowers/specs/2026-11-17-agent-live-board-design.md): ai cũng xem; việc chỉ hiện việc mình đọc được.
  { key: "agents-live", href: "/agents/live", label: "Agent Control", icon: "bot", perm: null, section: "main" },
  // Dạy agent (Users → Agent AI → Kiến thức / Bộ nhớ / Quy trình): owner 2026-11-27 mở cho mọi người — thêm, đọc, duyệt kiến thức.
  { key: "agents-ai", href: "/users/agents", label: "Agent AI", icon: "lightbulb", perm: null, section: "main" },
  // Nhân sự (OGS-13): ai đăng nhập cũng thấy danh sách NV đang làm; thêm / sửa / danh mục cần hr.manage (kiểm trong trang).
  { key: "hr", href: "/hr/employees", label: "Nhân sự", icon: "briefcase", perm: null, section: "main" },
  // Tổng quan CEO – tab Điều hành (OGS-36): mục riêng theo quyền "Xem Tổng quan CEO" (admin hệ thống luôn có), không thay trang chủ.
  { key: "ceo", href: "/ceo", label: "Tổng quan CEO", icon: "gauge", perm: CEO_RADAR_VIEWER_PERM, section: "main" },
  { key: "activity", href: "/activity", label: "Activity", icon: "activity", perm: "activity.view", section: "admin" },
  { key: "users", href: "/users", label: "Users", icon: "users", perm: "users.view", section: "admin" },
  { key: "roles", href: "/roles", label: "Roles", icon: "shield-check", perm: "roles.view", section: "admin" },
  // OGS-267 bổ sung: chỉ CEO có products.view (PRODUCTS_VIEWER_PERM).
  { key: "products", href: "/products", label: "Product line", icon: "package", perm: PRODUCTS_VIEWER_PERM, section: "admin" },
  { key: "notifications", href: "/notifications/send", label: "Notifications", icon: "bell", perm: "notifications.view", section: "admin" },
  // Trang Cài đặt (OGS-18): gom Left Menu (menus.manage) + Giao diện (OGS-9, chỉ admin hệ thống) thành các tab — có 1 trong 2 quyền là thấy.
  // Thay 2 mục cũ "menus" (/users/menus) và "appearance" (/settings/appearance); 2 link cũ tự chuyển sang tab tương ứng.
  { key: "settings", href: "/settings", label: "Cài đặt", icon: "settings", perm: ["menus.manage", ADMIN_ONLY_PERM], section: "admin" },
];
const BUILTIN_BY_KEY = new Map(BUILTIN_MENU.map((b) => [b.key, b]));
export const builtinDef = (key: string) => BUILTIN_BY_KEY.get(key);

/** Người xem có thấy mục built-in không (perm null = ai cũng thấy; mảng = có 1 quyền là đủ). */
export function canSeeBuiltin(b: Pick<BuiltinMenuDef, "perm">, canSee: (perm: string) => boolean): boolean {
  if (!b.perm) return true;
  return typeof b.perm === "string" ? canSee(b.perm) : b.perm.some(canSee);
}

export const MENU_LIMITS = { sections: 12, itemsPerSection: 40, label: 60, url: 1000 } as const;

// ========== Kiểu + schema ==========

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const labelSchema = z.string().trim().max(MENU_LIMITS.label);
const iconSchema = z.string().refine(isMenuIcon).nullish();

const builtinItemSchema = z.object({
  id: idSchema,
  kind: z.literal("builtin"),
  key: z.string().max(40),
  label: labelSchema.nullish(),
  icon: iconSchema,
  hidden: z.boolean().optional(),
  /** Mở tab mới. Không có → mặc định theo loại (xem opensInNewTab). */
  newTab: z.boolean().optional(),
});
const linkItemSchema = z.object({
  id: idSchema,
  kind: z.literal("link"),
  url: z.string().max(MENU_LIMITS.url),
  label: labelSchema.min(1, "Tên mục không được trống"),
  icon: iconSchema,
  hidden: z.boolean().optional(),
  newTab: z.boolean().optional(),
});
export const menuItemSchema = z.discriminatedUnion("kind", [builtinItemSchema, linkItemSchema]);
export const menuSectionSchema = z.object({
  id: idSchema,
  label: labelSchema,
  items: z.array(menuItemSchema).max(MENU_LIMITS.itemsPerSection),
});
export const menuLayoutSchema = z.array(menuSectionSchema).max(MENU_LIMITS.sections);

export type MenuItem = z.infer<typeof menuItemSchema>;
export type MenuSection = z.infer<typeof menuSectionSchema>;
export type MenuLayout = MenuSection[];

/** Link ngoài (http/https) — khác link trong app ("/…"). */
export const isExternalItem = (it: MenuItem) => it.kind === "link" && !it.url.startsWith("/");

/** Mục có mở tab mới không: theo cờ người setup; chưa đặt → link ngoài mở tab mới, trang trong app mở tại chỗ. */
export const opensInNewTab = (it: MenuItem) => it.newTab ?? isExternalItem(it);

/** Id ngắn cho nhóm / mục mới (không cần chống đoán — chỉ để phân biệt trong 1 bố cục). */
export function newMenuId(prefix: "s" | "i" = "i"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/** Bố cục mặc định (khi chưa có profile nào): giống menu cứng trước QMSDEV-14. */
export function defaultLayout(): MenuLayout {
  const section = (id: "main" | "admin", label: string): MenuSection => ({
    id,
    label,
    items: BUILTIN_MENU.filter((b) => b.section === id).map((b) => ({ id: `b_${b.key}`, kind: "builtin" as const, key: b.key })),
  });
  return [section("main", ""), section("admin", "Admin")];
}

// ========== Link dán vào ==========

export type LinkResult = { ok: true; url: string; external: boolean; builtinKey: string | null } | { ok: false; error: string };

const stripSlash = (p: string) => (p.length > 1 && p.endsWith("/") ? p.slice(0, -1) : p);

/** Trang built-in có đúng đường dẫn này (bỏ query / hash / dấu / cuối). */
export function builtinKeyForPath(path: string): string | null {
  const pathname = stripSlash(path.split(/[?#]/)[0] || "/");
  return BUILTIN_MENU.find((b) => b.href === pathname)?.key ?? null;
}

/**
 * Chuẩn hoá link người dùng dán: cùng domain app → đường dẫn tương đối "/…"; http(s) domain khác → link ngoài
 * (mở tab mới); còn lại (javascript:, data:, "//host") → lỗi. `appOrigin` = window.location.origin (client) — server
 * không truyền thì chỉ kiểm tra dạng.
 */
export function normalizeMenuLink(raw: string, appOrigin?: string): LinkResult {
  const input = raw.trim();
  if (!input) return { ok: false, error: "Chưa nhập link" };
  if (input.length > MENU_LIMITS.url) return { ok: false, error: "Link quá dài" };
  if (input.startsWith("/") && !input.startsWith("//") && !input.startsWith("/\\")) {
    return { ok: true, url: input, external: false, builtinKey: builtinKeyForPath(input) };
  }
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`);
  } catch {
    return { ok: false, error: "Link không hợp lệ" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, error: "Chỉ nhận link http / https" };
  if (!u.hostname.includes(".") && u.hostname !== "localhost") return { ok: false, error: "Link không hợp lệ" };
  if (appOrigin && u.origin === appOrigin) {
    const path = `${u.pathname}${u.search}${u.hash}` || "/";
    return { ok: true, url: path, external: false, builtinKey: builtinKeyForPath(path) };
  }
  return { ok: true, url: u.toString(), external: true, builtinKey: null };
}

/** Link đã lưu còn hợp lệ không (server kiểm tra lại, không tin client). */
export function isSafeStoredLink(url: string): boolean {
  if (url.startsWith("/")) return !url.startsWith("//") && !url.startsWith("/\\");
  const r = normalizeMenuLink(url);
  return r.ok && r.external;
}

/** Đoán tên mục từ link: đoạn cuối đường dẫn hoặc tên miền. */
export function guessLinkLabel(url: string): string {
  try {
    const u = new URL(url, "https://app.local");
    const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
    const base = u.hostname === "app.local" ? last : last && !/^[\w-]{20,}$/.test(last) ? last : u.hostname.replace(/^www\./, "");
    const text = base.replace(/[-_]+/g, " ").trim();
    return (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, MENU_LIMITS.label) || "Link";
  } catch {
    return "Link";
  }
}

// ========== Ghép + làm sạch bố cục ==========

/**
 * Làm sạch bố cục đã lưu: bỏ dữ liệu sai, mục built-in không còn tồn tại / trùng, link không an toàn, id trùng;
 * rồi THÊM các trang built-in còn thiếu vào cuối nhóm mặc định của nó (để không ai "mất" trang mới).
 * Không hợp lệ / rỗng → bố cục mặc định.
 */
export function sanitizeLayout(raw: unknown): MenuLayout {
  if (!Array.isArray(raw) || raw.length === 0) return defaultLayout();
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const uniqueId = (id: string, prefix: "s" | "i") => {
    let next = id;
    while (seenIds.has(next)) next = newMenuId(prefix);
    seenIds.add(next);
    return next;
  };
  const sections: MenuLayout = [];
  for (const rawSection of raw.slice(0, MENU_LIMITS.sections)) {
    const sec = menuSectionSchema.omit({ items: true }).safeParse(rawSection);
    if (!sec.success) continue;
    const rawItems: unknown[] = Array.isArray((rawSection as { items?: unknown }).items) ? (rawSection as { items: unknown[] }).items : [];
    const items: MenuItem[] = [];
    for (const rawItem of rawItems) {
      const parsed = menuItemSchema.safeParse(rawItem);
      if (!parsed.success) continue;
      const it = parsed.data;
      if (it.kind === "builtin") {
        if (!BUILTIN_BY_KEY.has(it.key) || seenKeys.has(it.key)) continue;
        seenKeys.add(it.key);
      } else if (!isSafeStoredLink(it.url)) continue;
      if (items.length >= MENU_LIMITS.itemsPerSection) break;
      items.push({ ...it, id: uniqueId(it.id, "i") });
    }
    sections.push({ id: uniqueId(sec.data.id, "s"), label: sec.data.label, items });
  }
  if (sections.length === 0) return defaultLayout();
  for (const b of BUILTIN_MENU) {
    if (seenKeys.has(b.key)) continue;
    const target = sections.find((s) => s.id === b.section) ?? (b.section === "admin" ? sections[sections.length - 1] : sections[0]);
    target.items.push({ id: uniqueId(`b_${b.key}`, "i"), kind: "builtin", key: b.key });
  }
  return sections;
}

export type MenuSource = "personal" | "profile" | "default-profile" | "system";

/** Chọn bố cục theo thứ tự ưu tiên. Profile đang áp dụng bị khoá → bỏ qua menu cá nhân + không cho tự sửa. */
export function pickLayout(opts: {
  personal: unknown | null;
  profile: { items: unknown; locked: boolean } | null;
  defaultProfile: { items: unknown; locked: boolean } | null;
}): { layout: MenuLayout; source: MenuSource; locked: boolean } {
  const applied = opts.profile ?? opts.defaultProfile;
  const locked = applied?.locked ?? false;
  if (opts.personal != null && !locked) return { layout: sanitizeLayout(opts.personal), source: "personal", locked };
  if (opts.profile) return { layout: sanitizeLayout(opts.profile.items), source: "profile", locked };
  if (opts.defaultProfile) return { layout: sanitizeLayout(opts.defaultProfile.items), source: "default-profile", locked };
  return { layout: defaultLayout(), source: "system", locked: false };
}

// ========== Render ==========

export interface ResolvedMenuItem {
  id: string;
  href: string;
  label: string;
  icon: MenuIconKey;
  /** Link ngoài (http/https) → dùng <a>, không dùng next/link. */
  external: boolean;
  newTab: boolean;
}
export interface ResolvedMenuSection {
  id: string;
  label: string;
  items: ResolvedMenuItem[];
}

/**
 * Bố cục → thứ sidebar vẽ: bỏ mục ẩn, mục built-in người xem không có quyền, nhóm rỗng.
 * `builtinLabel` (OGS-73): nhãn mặc định của trang có sẵn theo ngôn ngữ giao diện; tên người setup tự đặt giữ nguyên.
 */
export function resolveMenu(
  layout: MenuLayout,
  canSee: (perm: string) => boolean,
  builtinLabel?: (key: string) => string | undefined,
): ResolvedMenuSection[] {
  const out: ResolvedMenuSection[] = [];
  for (const s of layout) {
    const items: ResolvedMenuItem[] = [];
    for (const it of s.items) {
      if (it.hidden) continue;
      if (it.kind === "builtin") {
        const b = BUILTIN_BY_KEY.get(it.key);
        if (!b || !canSeeBuiltin(b, canSee)) continue;
        items.push({ id: it.id, href: b.href, label: it.label?.trim() || builtinLabel?.(b.key) || b.label, icon: it.icon ?? b.icon, external: false, newTab: opensInNewTab(it) });
      } else {
        const external = isExternalItem(it);
        items.push({ id: it.id, href: it.url, label: it.label, icon: it.icon ?? (external ? "external-link" : "link"), external, newTab: opensInNewTab(it) });
      }
    }
    if (items.length) out.push({ id: s.id, label: s.label, items });
  }
  return out;
}

/** Bỏ các mục built-in người xem không có quyền (để màn tự sửa không hiện trang họ không vào được). */
export function visibleLayout(layout: MenuLayout, canSee: (perm: string) => boolean): MenuLayout {
  return layout.map((s) => ({
    ...s,
    items: s.items.filter((it) => {
      if (it.kind !== "builtin") return true;
      const b = BUILTIN_BY_KEY.get(it.key);
      return !b || canSeeBuiltin(b, canSee);
    }),
  }));
}

/** Mục đang active: href nội bộ khớp dài nhất với pathname ("/users/menus" thắng "/users"; "/" chỉ khớp đúng "/"). */
export function activeMenuHref(pathname: string, hrefs: readonly string[]): string | null {
  let best: string | null = null;
  for (const raw of hrefs) {
    if (!raw.startsWith("/")) continue;
    const href = stripSlash(raw.split(/[?#]/)[0]);
    const hit = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
    if (hit && (best === null || stripSlash(best.split(/[?#]/)[0]).length < href.length)) best = raw;
  }
  return best;
}

// ========== Sửa bố cục (kéo thả) ==========

export interface ItemPos {
  section: number;
  index: number;
}

/** Chuyển mục từ `from` tới `to` (index trong nhóm đích, tính TRƯỚC khi gỡ mục). Trả bố cục mới. */
export function moveItem(layout: MenuLayout, from: ItemPos, to: ItemPos): MenuLayout {
  const src = layout[from.section];
  const dst = layout[to.section];
  if (!src || !dst || !src.items[from.index]) return layout;
  const next = layout.map((s) => ({ ...s, items: [...s.items] }));
  const [item] = next[from.section].items.splice(from.index, 1);
  let index = Math.max(0, Math.min(to.index, layout[to.section].items.length));
  if (from.section === to.section && from.index < index) index -= 1;
  next[to.section].items.splice(index, 0, item);
  return next;
}

/** Chuyển nhóm `from` tới vị trí `to` (tính trước khi gỡ). */
export function moveSection(layout: MenuLayout, from: number, to: number): MenuLayout {
  if (!layout[from]) return layout;
  const next = [...layout];
  const [s] = next.splice(from, 1);
  let index = Math.max(0, Math.min(to, layout.length));
  if (from < index) index -= 1;
  next.splice(index, 0, s);
  return next;
}
