import vi from "./messages/vi.json";
import en from "./messages/en.json";

// Chữ song ngữ VI / EN của Company Hub (OGS-34). THUẦN — dùng chung server + client; test: hub-i18n.test.ts (khoá vi ↔ en khớp,
// mọi khoá code dùng đều có).
// Bộ chữ chung OGS-73 (messages/*.json + next-intl) CHƯA gộp vào develop khi làm việc này → Hub dùng bộ chữ riêng, cùng dạng cây
// `companyHub.*` và cùng cookie ngôn ngữ `ogs_locale`. Khi OGS-73 vào develop: chép cây `companyHub` vào messages/vi.json / en.json,
// đổi hubT → useTranslations / getTranslations("companyHub") và getHubLocale → getAppLocale.

export const HUB_LOCALES = ["vi", "en"] as const;
export type HubLocale = (typeof HUB_LOCALES)[number];

/** Cookie ngôn ngữ — trùng tên với OGS-73 (src/i18n/locale.ts LOCALE_COOKIE). */
export const HUB_LOCALE_COOKIE = "ogs_locale";
export const HUB_LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function normalizeHubLocale(value: unknown): HubLocale {
  return value === "en" ? "en" : "vi";
}

type Tree = { [key: string]: string | Tree };

export const HUB_MESSAGES: Record<HubLocale, Tree> = {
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

/** Bộ dịch: khoá "a.b" trong cây companyHub; thiếu ở EN → bản VI; thiếu cả hai → trả khoá. `{tên}` thay bằng vars. */
export function hubTranslator(locale: HubLocale): HubTranslator {
  const primary = HUB_MESSAGES[locale];
  return (key, vars) => {
    const raw = lookup(primary, key) ?? lookup(HUB_MESSAGES.vi, key) ?? key;
    if (!vars) return raw;
    return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  };
}

/** Mọi khoá dạng "a.b.c" (test so khoá vi ↔ en). */
export function flattenHubKeys(tree: Tree = HUB_MESSAGES.vi, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push(path);
    else out.push(...flattenHubKeys(v, path));
  }
  return out;
}

/** Ngày "YYYY-MM-DD" / ISO → "dd/mm/yyyy" (VI) hoặc "mm/dd/yyyy" (EN), theo giờ VN. */
export function formatHubDate(value: string | null | undefined, locale: HubLocale): string {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? `${value}T00:00:00+07:00` : value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "vi-VN", {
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
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
