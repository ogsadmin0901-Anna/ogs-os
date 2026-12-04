// Link Facebook / Link Google Maps của khách (EXC-2195 mục 4) — luật THUẦN dùng chung cho Sheet (đọc ô ở trình duyệt +
// updateCustomerCells kiểm lại ở server) và panel Kanban. Test: customer-links.test.ts.

/** Cột Sheet / trường của khách (tên cột DB giống key). */
export const CUSTOMER_LINK_FIELDS = ["facebookUrl", "googleMapsUrl"] as const;
export type CustomerLinkField = (typeof CUSTOMER_LINK_FIELDS)[number];

export const isCustomerLinkField = (key: string): key is CustomerLinkField => (CUSTOMER_LINK_FIELDS as readonly string[]).includes(key);

/** Nhãn ngắn (cột Sheet, dòng panel). */
export const CUSTOMER_LINK_LABEL: Record<CustomerLinkField, string> = { facebookUrl: "Facebook", googleMapsUrl: "Google Maps" };
/** Nhãn trong lịch sử thay đổi. */
export const CUSTOMER_LINK_LOG_LABEL: Record<CustomerLinkField, string> = { facebookUrl: "Link Facebook", googleMapsUrl: "Link Google Maps" };

/** Khớp VarChar(500) của cột. */
export const CUSTOMER_LINK_MAX = 500;
export const LINK_INVALID = "Link không hợp lệ";
export const LINK_TOO_LONG = `Link tối đa ${CUSTOMER_LINK_MAX} ký tự`;

export type LinkResult = { ok: true; value: string | null } | { ok: false; error: string };

const HTTP_SCHEME = /^https?:\/\//i;
// "javascript:…", "mailto:…", "ftp://…" — có tên giao thức (chữ trước dấu ":" không phải số cổng như "abc.com:8080").
const OTHER_SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d)/i;

/**
 * Chữ người dùng nhập → link để lưu. Trống = xoá link (null). Thiếu http(s):// thì thêm https://. Không kiểm tên miền
 * (spec G3 — link rút gọn, link trang có nhiều dạng); giữ nguyên chữ người dán, chỉ viết thường phần "http(s)://".
 */
export function normalizeCustomerLink(raw: string | null | undefined): LinkResult {
  const text = (raw ?? "").trim();
  if (!text) return { ok: true, value: null };
  if (/\s/.test(text)) return { ok: false, error: LINK_INVALID };
  let link: string;
  const scheme = HTTP_SCHEME.exec(text);
  if (scheme) link = scheme[0].toLowerCase() + text.slice(scheme[0].length);
  else if (text.startsWith("//")) link = `https:${text}`;
  else if (OTHER_SCHEME.test(text)) return { ok: false, error: LINK_INVALID };
  else link = `https://${text}`;
  if (link.length > CUSTOMER_LINK_MAX) return { ok: false, error: LINK_TOO_LONG };
  let host: string;
  try {
    host = new URL(link).hostname;
  } catch {
    return { ok: false, error: LINK_INVALID };
  }
  // Cần tên miền có dấu chấm ("facebook.com", "maps.app.goo.gl"); "abc" / "https://" một mình không phải link.
  if (!host.includes(".") || host.startsWith(".") || host.endsWith(".")) return { ok: false, error: LINK_INVALID };
  return { ok: true, value: link };
}

/** Link mở được bằng nút (chỉ http/https — chặn dữ liệu lạ thành href nguy hiểm). */
export const openableLink = (value: string | null | undefined): string | null => (value && HTTP_SCHEME.test(value) ? value : null);
