import vi from "./messages/vi.json";
import en from "./messages/en.json";

// Chữ song ngữ VI / EN của Company Hub (OGS-34). THUẦN — dùng chung server + client; test: hub-i18n.test.ts (khoá vi ↔ en khớp,
// mọi khoá code dùng đều có).
// Ngôn ngữ = lựa chọn chung VI | EN của người dùng (OGS-73 — getHubLocale đọc next-intl getLocale; nút VI | EN chung ở menu
// người dùng / Hồ sơ). Bộ chữ riêng `companyHub.*` này đợt 2 của OGS-73 chép vào messages/*.json.
// Chữ MỚI từ OGS-207 (bộ lọc, chip nhóm, Bộ phận) nằm ở messages/{vi,en}.json chung, nhánh `components.companyHub` — gộp đè lên bộ
// riêng này (tham số `extra` của hubTranslator) nên vẫn gọi bằng cùng khoá (vd t("filters.clear")). Máy chủ / test lấy nhánh đó qua
// hub-i18n-app.ts; trình duyệt lấy từ next-intl (useMessages — không nhúng cả file chữ chung vào gói JS của Hub).

export const HUB_LOCALES = ["vi", "en"] as const;
export type HubLocale = (typeof HUB_LOCALES)[number];

export function normalizeHubLocale(value: unknown): HubLocale {
  return value === "en" ? "en" : "vi";
}

export type HubMessageTree = { [key: string]: string | HubMessageTree };
type Tree = HubMessageTree;

/** Gộp sâu `extra` vào `base` (khoá trùng: lấy `extra`). */
export function mergeHubTree(base: Tree, extra: Tree | undefined): Tree {
  if (!extra) return base;
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    const prev = out[k];
    out[k] = typeof v !== "string" && prev && typeof prev !== "string" ? mergeHubTree(prev, v) : v;
  }
  return out;
}

/** Nhánh `components.companyHub` của cây chữ chung (messages/*.json hoặc useMessages()); không có → undefined. */
export function appHubBranch(tree: unknown): Tree | undefined {
  const components = (tree as { components?: unknown } | null | undefined)?.components;
  const branch = (components as { companyHub?: unknown } | undefined)?.companyHub;
  return branch && typeof branch === "object" ? (branch as Tree) : undefined;
}

/** Bộ chữ riêng của Hub (chưa gộp chữ OGS-207 ở file chung). */
export const HUB_BASE_MESSAGES: Record<HubLocale, Tree> = {
  vi: (vi as Tree).companyHub as Tree,
  en: (en as Tree).companyHub as Tree,
};

function lookup(tree: Tree, key: string): string | null {
  let node: string | Tree | undefined = tree;
  for (const part of key.split(".")) {
    if (!node || typeof node === "string") return null;
    node = node[part];
  }
  return typeof node === "string" ? node : null;
}

export type HubTranslator = (key: string, vars?: Record<string, string | number>) => string;

/**
 * Bộ dịch: khoá "a.b" trong cây companyHub (+ `extra` = nhánh components.companyHub của file chữ chung, theo đúng ngôn ngữ; `extraVi`
 * = nhánh đó bản VI để dự phòng); thiếu ở EN → bản VI; thiếu cả hai → trả khoá. `{tên}` thay bằng vars.
 */
export function hubTranslator(locale: HubLocale, extra?: Tree, extraVi?: Tree): HubTranslator {
  const primary = mergeHubTree(HUB_BASE_MESSAGES[locale], extra);
  const fallback = mergeHubTree(HUB_BASE_MESSAGES.vi, extraVi ?? (locale === "vi" ? extra : undefined));
  return (key, vars) => {
    const raw = lookup(primary, key) ?? lookup(fallback, key) ?? key;
    if (!vars) return raw;
    return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  };
}

/** Mọi khoá dạng "a.b.c" (test so khoá vi ↔ en). */
export function flattenHubKeys(tree: Tree, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push(path);
    else out.push(...flattenHubKeys(v, path));
  }
  return out;
}

/** Ngày "YYYY-MM-DD" / ISO → "dd/mm/yyyy" ở cả VI lẫn EN (OGS-273: ngày luôn dd/mm/yyyy), theo giờ VN. */
export function formatHubDate(value: string | null | undefined, locale: HubLocale): string {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? `${value}T00:00:00+07:00` : value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

/** Ngày giờ (dòng phiên bản). */
export function formatHubDateTime(value: string | null | undefined, locale: HubLocale): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
