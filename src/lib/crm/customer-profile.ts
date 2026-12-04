// Hồ sơ khách hàng (port từ arena-qms src/lib/crm/club.ts — CHỈ phần chung, đã bỏ club / bàn / bảng điểm / sản phẩm đã bán):
// loại liên hệ, tab Khách hàng | B2B, kiểu xem trang Khách hàng, tỉnh thành, vị trí (parse toạ độ / link bản đồ / Plus Code),
// tìm địa chỉ. Không import server — dùng chung client / server / node:test.

export const CONTACT_TYPES = [
  { value: "CUSTOMER", label: "Khách hàng" },
  // EXC-2178: người giới thiệu khách (contact B2B, CTV) — nằm ở tab B2B của trang Khách hàng, không lẫn với khách thật.
  { value: "B2B", label: "B2B" },
] as const;
export type ContactType = (typeof CONTACT_TYPES)[number]["value"];

/**
 * Ô "Loại liên hệ" trong file Excel (khách hàng / deal) → giá trị lưu. Nhận nhãn ("Khách hàng", "B2B") hoặc
 * mã (CUSTOMER / B2B), không phân biệt dấu / hoa thường. Ô trống → null; chữ lạ → undefined (người gọi bỏ qua).
 */
export function parseContactTypeCell(raw: string | null | undefined): ContactType | null | undefined {
  const t = fold(raw ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return CONTACT_TYPES.find((c) => fold(c.label) === t || c.value.toLowerCase() === t)?.value;
}

/** Tab ở đầu trang Khách hàng (EXC-2178): "customer" = mọi contact không phải B2B · "b2b" = chỉ contact B2B. */
export const CUSTOMER_LIST_TABS = [
  { value: "customer", label: "Khách hàng" },
  { value: "b2b", label: "B2B" },
] as const;
export type CustomerListTab = (typeof CUSTOMER_LIST_TABS)[number]["value"];

/** `?tab=` trên đường dẫn → tab hợp lệ; thiếu / lạ → tab Khách hàng (mặc định). */
export function parseCustomerListTab(raw: string | null | undefined): CustomerListTab {
  return raw === "b2b" ? "b2b" : "customer";
}

/** Khách thuộc tab nào — khách cũ chưa có loại (null) tính là Khách hàng. */
export function customerListTabOf(contactType: string | null | undefined): CustomerListTab {
  return contactType === "B2B" ? "b2b" : "customer";
}

/** Lọc danh sách theo tab đang mở (tìm kiếm / bộ lọc khác chạy trên kết quả này). */
export function filterByCustomerListTab<T extends { contactType?: string | null }>(rows: readonly T[], tab: CustomerListTab): T[] {
  return rows.filter((r) => customerListTabOf(r.contactType) === tab);
}

/**
 * Kiểu xem của trang Khách hàng (EXC-2191, góp ý binh.lt 02/12): "Danh sách | Sheet | Kanban" — nút cạnh nhau, dưới thanh
 * tab Khách hàng | B2B. Kanban chỉ cho người dùng được Kanban (thành viên space CRM) và là kiểu xem mở sẵn của họ.
 */
export type CustomerPageView = "list" | "sheet" | "kanban" | "map";

export const CUSTOMER_PAGE_VIEWS: readonly { value: CustomerPageView; label: string }[] = [
  { value: "list", label: "Danh sách" },
  { value: "sheet", label: "Sheet" },
  { value: "kanban", label: "Kanban" },
  // EXC-2219: ngay cạnh Kanban — ghim khách có vị trí theo tab đang mở + bộ lọc Kanban, cùng quyền xem với Kanban (spec G3).
  { value: "map", label: "Bản đồ" },
];

/** Kiểu xem chỉ cho người dùng được Kanban (thành viên space CRM). */
const KANBAN_ONLY_VIEWS: readonly CustomerPageView[] = ["kanban", "map"];

/** Nút kiểu xem hiện được: bỏ Kanban / Bản đồ khi không có quyền (không hiện mờ), bỏ Sheet khi trang không có Sheet. */
export function customerPageViews(opts: { canKanban: boolean; hasSheet: boolean }): { value: CustomerPageView; label: string }[] {
  return CUSTOMER_PAGE_VIEWS.filter(
    (v) => (!KANBAN_ONLY_VIEWS.includes(v.value) || opts.canKanban) && (v.value !== "sheet" || opts.hasSheet),
  );
}

/**
 * `?view=` → kiểu xem mở. list / sheet → đúng kiểu đó; còn lại (thiếu, lạ, kanban) → Kanban với người dùng được Kanban,
 * null với người khác = danh sách theo kiểu Danh sách / Sheet đã nhớ trên trình duyệt (EXC-2027).
 */
export function parseCustomerPageView(raw: string | null | undefined, canKanban: boolean): CustomerPageView | null {
  if (raw === "list" || raw === "sheet") return raw;
  if (raw === "map" && canKanban) return raw;
  return canKanban ? "kanban" : null;
}

/**
 * Chuỗi tham số đường dẫn khi đổi kiểu xem / tab: giữ nguyên các tham số khác (bộ lọc Kanban owner / src / prov / grp / q,
 * bộ lọc danh sách f / sort, ?tab / ?view) để quay lại vẫn đúng lọc. Kanban = bỏ ?view (kiểu mở sẵn); tab Khách hàng =
 * bỏ ?tab (tab mặc định, như EXC-2178). Trả "" hoặc "?…".
 */
export function customerPageSearch(currentSearch: string, patch: { view?: CustomerPageView; tab?: CustomerListTab }): string {
  const params = new URLSearchParams(currentSearch);
  if (patch.view === "kanban") params.delete("view");
  else if (patch.view) params.set("view", patch.view);
  if (patch.tab === "customer") params.delete("tab");
  else if (patch.tab) params.set("tab", patch.tab);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/** Lọc Kanban theo tab đang mở (Kanban là một kiểu xem của tab Khách hàng / B2B như Danh sách, Sheet). */
export function contactTypeWhereOfTab(tab: CustomerListTab): { contactType: string | { not: string } } {
  return tab === "b2b" ? { contactType: "B2B" } : { contactType: { not: "B2B" } };
}

/** 34 tỉnh / thành Việt Nam (sau sáp nhập 07/2025) — gợi ý cho ô Tỉnh thành (vẫn gõ tự do được). */
export const VN_PROVINCES = [
  "Hà Nội", "TP. Hồ Chí Minh", "Hải Phòng", "Đà Nẵng", "Huế", "Cần Thơ",
  "An Giang", "Bắc Ninh", "Cà Mau", "Cao Bằng", "Đắk Lắk", "Điện Biên", "Đồng Nai", "Đồng Tháp", "Gia Lai", "Hà Tĩnh",
  "Hưng Yên", "Khánh Hòa", "Lai Châu", "Lâm Đồng", "Lạng Sơn", "Lào Cai", "Nghệ An", "Ninh Bình", "Phú Thọ", "Quảng Ngãi",
  "Quảng Ninh", "Quảng Trị", "Sơn La", "Tây Ninh", "Thái Nguyên", "Thanh Hóa", "Tuyên Quang", "Vĩnh Long",
] as const;

export const DEFAULT_COUNTRY = "Việt Nam";

/** "khanh hoa" / "Khánh Hoà" → "Khánh Hòa" (tên chuẩn trong VN_PROVINCES); không khớp → giữ nguyên chuỗi nhập. */
export function canonicalProvince(raw: string): string {
  const t = fold(raw.replace(/^(tỉnh|thành phố|tp\.?)\s+/i, ""));
  return VN_PROVINCES.find((p) => fold(p.replace(/^TP\.\s*/, "")) === t) ?? raw.trim();
}

const labelOf = <T extends readonly { value: string; label: string }[]>(list: T, value: string | null | undefined): string =>
  (value && list.find((x) => x.value === value)?.label) || "";

export const contactTypeLabel = (v: string | null | undefined) => labelOf(CONTACT_TYPES, v);

// ========== Vị trí (Location) ==========

export interface LatLng {
  lat: number;
  lng: number;
}

export const isValidLatLng = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const NUM = "(-?\\d{1,3}(?:\\.\\d+)?)";

function pair(lat: string, lng: string): LatLng | null {
  const a = Number(lat);
  const b = Number(lng);
  return isValidLatLng(a, b) ? { lat: round6(a), lng: round6(b) } : null;
}

/** Link rút gọn Google Maps (cần server đi theo redirect mới biết toạ độ). */
export function isShortMapsLink(input: string): boolean {
  try {
    const u = new URL(input.trim());
    return u.protocol === "https:" && (u.hostname === "maps.app.goo.gl" || (u.hostname === "goo.gl" && u.pathname.startsWith("/maps")));
  } catch {
    return false;
  }
}

// ========== Plus Code (Open Location Code) ==========
// Dòng địa chỉ Google Maps hay bắt đầu bằng mã như "XM8P+9HP, 26 Đại lộ Bình Dương, …" (mã rút gọn: cần điểm tham chiếu
// gần đó, sai số ≤ ~55 km — lấy theo tên tỉnh / thành trong chuỗi, không có thì dùng TP.HCM).

const OLC_ALPHABET = "23456789CFGHJMPQRVWX";
const OLC_RE = /(?:^|[\s,(])([23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,3})(?=$|[\s,)])/i;

/** Điểm tham chiếu cho mã rút gọn: [từ khoá không dấu, lat, lng]. */
const OLC_REFERENCES: readonly (readonly [string, number, number])[] = [
  ["ha noi", 21.03, 105.85],
  ["hai phong", 20.85, 106.68],
  ["da nang", 16.05, 108.2],
  ["hue", 16.46, 107.59],
  ["can tho", 10.03, 105.78],
  ["nha trang", 12.24, 109.19],
  ["khanh hoa", 12.24, 109.19],
  ["lam dong", 11.94, 108.44],
  ["da lat", 11.94, 108.44],
  ["nghe an", 18.68, 105.68],
  ["thanh hoa", 19.81, 105.78],
  ["quang ninh", 21.01, 107.29],
  ["ho chi minh", 10.78, 106.7],
];
const DEFAULT_REFERENCE: LatLng = { lat: 10.78, lng: 106.7 };

/** Điểm tham chiếu cho mã Plus Code rút gọn theo tên tỉnh / thành trong chuỗi dán. */
export function guessReference(text: string): LatLng {
  const t = fold(text);
  const hit = OLC_REFERENCES.find(([k]) => t.includes(k));
  return hit ? { lat: hit[1], lng: hit[2] } : DEFAULT_REFERENCE;
}

function olcDecodeFull(code: string): LatLng | null {
  const digits = code.replace("+", "").toUpperCase();
  if (digits.length < 10 || [...digits].some((c) => !OLC_ALPHABET.includes(c))) return null;
  let lat = -90;
  let lng = -180;
  let res = 20;
  for (let i = 0; i < 10; i += 2) {
    lat += OLC_ALPHABET.indexOf(digits[i]) * res;
    lng += OLC_ALPHABET.indexOf(digits[i + 1]) * res;
    if (i < 8) res /= 20;
  }
  // res = 0.000125 (độ) sau 5 cặp; các chữ số lưới (4 × 5) chia nhỏ tiếp.
  let latRes = 0.000125;
  let lngRes = 0.000125;
  for (let i = 10; i < digits.length && i < 15; i += 1) {
    const d = OLC_ALPHABET.indexOf(digits[i]);
    latRes /= 5;
    lngRes /= 4;
    lat += Math.floor(d / 4) * latRes;
    lng += (d % 4) * lngRes;
  }
  return { lat: lat + latRes / 2, lng: lng + lngRes / 2 };
}

/** Mã rút gọn → mã đầy đủ gần `ref` nhất. */
function olcRecover(short: string, ref: LatLng): LatLng | null {
  const plus = short.indexOf("+");
  const missing = 8 - plus;
  if (missing <= 0) return olcDecodeFull(short);
  if (missing % 2 !== 0) return null;
  const lat = Math.min(90, Math.max(-90, ref.lat)) + 90;
  const lng = ((ref.lng + 180) % 360 + 360) % 360;
  const prefixPairs = missing / 2;
  let rl = lat;
  let rg = lng;
  let res = 20;
  let prefix = "";
  for (let i = 0; i < prefixPairs; i += 1) {
    const a = Math.floor(rl / res);
    const b = Math.floor(rg / res);
    prefix += OLC_ALPHABET[Math.min(19, a)] + OLC_ALPHABET[Math.min(19, b)];
    rl -= a * res;
    rg -= b * res;
    res /= 20;
  }
  const cand = olcDecodeFull(prefix + short.toUpperCase());
  if (!cand) return null;
  const areaRes = 20 / 20 ** (prefixPairs - 1) ; // độ phân giải của chữ số cuối trong tiền tố
  const half = areaRes / 2;
  let { lat: cl, lng: cg } = cand;
  if (ref.lat + half < cl && cl - areaRes >= -90) cl -= areaRes;
  else if (ref.lat - half > cl && cl + areaRes <= 90) cl += areaRes;
  if (ref.lng + half < cg) cg -= areaRes;
  else if (ref.lng - half > cg) cg += areaRes;
  return { lat: cl, lng: cg };
}

/** Plus Code trong chuỗi ("XM8P+9HP, 26 Đại lộ…") → toạ độ. `ref` = điểm gần đó cho mã rút gọn. */
export function parsePlusCode(input: string, ref?: LatLng | null): LatLng | null {
  const m = OLC_RE.exec(input);
  if (!m) return null;
  const code = m[1].toUpperCase();
  const plus = code.indexOf("+");
  const p = plus === 8 ? olcDecodeFull(code) : plus < 8 ? olcRecover(code, ref ?? guessReference(input)) : null;
  return p && isValidLatLng(p.lat, p.lng) ? { lat: round6(p.lat), lng: round6(p.lng) } : null;
}

/**
 * Lấy toạ độ từ chuỗi người dùng dán: "10.77, 106.69" · link Google Maps (…/@10.77,106.69,17z · ?q=10.77,106.69 ·
 * !3d10.77!4d106.69 · ll= / query= / center=) · link OpenStreetMap (#map=17/10.77/106.69, mlat/mlon). null = không đọc được.
 */
export function parseLocation(input: string | null | undefined, ref?: LatLng | null): LatLng | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch {
    /* giữ nguyên */
  }
  const plain = new RegExp(`^${NUM}\\s*[,;\\s]\\s*${NUM}$`).exec(text);
  if (plain) return pair(plain[1], plain[2]);
  // Ghim chính xác (!3d lat !4d lng) ưu tiên hơn tâm khung nhìn (@lat,lng).
  const pin = new RegExp(`!3d${NUM}!4d${NUM}`).exec(text);
  if (pin) return pair(pin[1], pin[2]);
  const osmMarker = new RegExp(`[?&]mlat=${NUM}&mlon=${NUM}`).exec(text);
  if (osmMarker) return pair(osmMarker[1], osmMarker[2]);
  const param = new RegExp(`[?&](?:q|ll|query|center|destination|daddr)=(?:loc:)?${NUM}\\s*,\\s*${NUM}`).exec(text);
  if (param) return pair(param[1], param[2]);
  const at = new RegExp(`@${NUM},${NUM}`).exec(text);
  if (at) return pair(at[1], at[2]);
  const osm = new RegExp(`#map=\\d+(?:\\.\\d+)?/${NUM}/${NUM}`).exec(text);
  if (osm) return pair(osm[1], osm[2]);
  return parsePlusCode(text, ref);
}

export const googleMapsUrl = (p: LatLng) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
export const formatLatLng = (p: LatLng) => `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;

// ========== Tìm địa chỉ ==========

/** Các cách rút gọn địa chỉ để thử lần lượt: nguyên văn → bỏ số nhà → chỉ phần đường trở đi → 3 cấp cuối. */
export function addressQueries(raw: string): string[] {
  const full = raw.replace(/\s+/g, " ").trim();
  const parts = full.split(",").map((x) => x.trim()).filter(Boolean);
  const noNumber = parts.length > 0 ? [parts[0].replace(/^\s*(?:số\s*)?[\d/\-]+[a-zA-Z]?\s+/i, ""), ...parts.slice(1)].join(", ") : full;
  const useful = parts.filter((x) => x.length > 1 && !/^(p|q|x)\.?$/i.test(x));
  const out = [full, noNumber, useful.slice(1).join(", "), useful.slice(-3).join(", ")];
  return [...new Set(out.filter((x) => x.length >= 3))];
}

/** Giá trị đặc biệt "chưa gán" cho bộ lọc người / nguồn / tỉnh. */
export const NONE = "__none";

/** Bỏ dấu + chữ thường để tìm "ha noi" ra "Hà Nội". */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

/** Khách đã có vị trí trên bản đồ. */
export const hasLocation = (r: { latitude: number | null; longitude: number | null }) => r.latitude != null && r.longitude != null;

/** Khung bản đồ ban đầu: vừa đủ mọi điểm; không điểm nào → giữa Việt Nam. */
export function boundsOf(points: readonly LatLng[]): { south: number; west: number; north: number; east: number } | null {
  if (points.length === 0) return null;
  let south = 90, north = -90, west = 180, east = -180;
  for (const p of points) {
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
  }
  return { south, west, north, east };
}

export const VN_CENTER: LatLng = { lat: 16.0, lng: 106.5 };
