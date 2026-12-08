// Bộ lọc danh sách trên URL (OGS-63 phần B) — luật THUẦN, có test (url-state-model.test.ts). Hook: src/hooks/use-url-state.ts.
// URL chỉ mang MÃ và giá trị lọc (kỳ, trạng thái, người, sắp xếp, trang, from = mã khách) — không tên, SĐT, email, ghi chú, số tiền
// (spec mục 6). Tham số sai / lạ → codec bỏ qua, dùng mặc định, không báo lỗi (mục 9).

export type SearchInput = string | URLSearchParams | { toString(): string } | null | undefined;

/** Cách đọc / ghi 1 bộ lọc trên URL. `write` chỉ trả các tham số KHÁC mặc định (URL gọn, mặc định = không có tham số). */
export interface UrlCodec<T> {
  /** Các tham số codec quản lý — tham số khác trên URL giữ nguyên. */
  keys: readonly string[];
  parse(params: URLSearchParams): T;
  write(state: T): URLSearchParams;
}

export function toParams(input: SearchInput): URLSearchParams {
  if (input instanceof URLSearchParams) return new URLSearchParams(input);
  const text = input == null ? "" : typeof input === "string" ? input : input.toString();
  return new URLSearchParams(text.startsWith("?") ? text.slice(1) : text);
}

/** Dấu phẩy giữ nguyên cho link dễ đọc (id cuid / mã không có ký tự lạ). */
const tidy = (qs: string): string => qs.replace(/%2C/gi, ",");

/** Dạng chuẩn của bộ lọc trên URL (đọc rồi ghi lại) — 2 URL cùng bộ lọc cho cùng chuỗi. */
export function canonicalSearch<T>(codec: UrlCodec<T>, input: SearchInput): string {
  return tidy(codec.write(codec.parse(toParams(input))).toString());
}

/**
 * Chuỗi search mới (có "?" hoặc rỗng): giữ tham số KHÔNG thuộc codec của URL hiện tại, thay phần của codec bằng `state`.
 * Không đụng tham số của khu khác (vd ?view=tasks của Calendar).
 */
export function mergeSearch<T>(current: SearchInput, codec: UrlCodec<T>, state: T): string {
  const params = toParams(current);
  for (const key of codec.keys) params.delete(key);
  const own = codec.write(state);
  for (const [key, value] of own) if (codec.keys.includes(key)) params.append(key, value);
  const qs = tidy(params.toString());
  return qs ? `?${qs}` : "";
}

// ── Đọc giá trị an toàn ──────────────────────────────────────────────────────────────────────────────────────────

/** Giá trị đầu của tham số, cắt khoảng trắng; vắng → "". */
export const firstParam = (params: URLSearchParams, key: string): string => (params.get(key) ?? "").trim();

/** Giá trị phải thuộc danh sách cho phép; lạ → `fallback`. */
export function oneOf<V extends string>(raw: string, allowed: readonly V[], fallback: V): V {
  return (allowed as readonly string[]).includes(raw) ? (raw as V) : fallback;
}

/** "a,b" → các giá trị thuộc danh sách cho phép, bỏ trùng, giữ thứ tự. */
export function listOf<V extends string>(raw: string, allowed: readonly V[]): V[] {
  const out: V[] = [];
  for (const part of raw.split(",")) {
    const value = part.trim();
    if ((allowed as readonly string[]).includes(value) && !out.includes(value as V)) out.push(value as V);
  }
  return out;
}

/** Số trang ≥ 1 (sai / vắng → 1). */
export function pageParam(raw: string, max = 10_000): number {
  if (!/^\d{1,6}$/.test(raw)) return 1;
  const n = Number(raw);
  return n >= 1 && n <= max ? n : 1;
}

/** Mã (id / mã bản ghi) hợp lệ để đưa lên URL: 1–40 ký tự chữ, số, gạch — không phải chữ tự do. */
export function isCodeLike(raw: string): boolean {
  return /^[A-Za-z0-9_-]{1,40}$/.test(raw);
}
