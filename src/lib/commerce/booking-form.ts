import { z } from "zod";
import { isYmd } from "@/lib/calendar-time";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { isHttpUrl } from "@/lib/commerce/commerce-ops-model";

// Mảnh zod dùng chung cho form booking creator / video (OGS-82). THUẦN. Lỗi = khoá chữ song ngữ "err.*" (màn hình dịch bằng ct),
// gom THEO Ô như commerce-ops-model.ts.

export type FieldErrors = Record<string, CommerceMsgKey>;

const msg = (key: CommerceMsgKey) => key;

export const MAX_MONEY = 1e15;

export const text = (max = 4000) => z.string({ error: msg("err.text") }).trim().max(max, msg("err.tooLong"));
export const reqText = (max = 200) => text(max).min(1, msg("err.required"));
export const optUrl = text(1000).refine((v) => v === "" || isHttpUrl(v), msg("err.url"));
export const reqUrl = text(1000).min(1, msg("err.required")).refine((v) => v === "" || isHttpUrl(v), msg("err.url"));
/** Ngày "YYYY-MM-DD" hoặc trống. */
export const optYmd = z.string({ error: msg("err.date") }).trim().refine((v) => v === "" || isYmd(v), msg("err.date"));
export const idField = z.string({ error: msg("err.required") }).trim().min(1, msg("err.required")).max(40, msg("err.required"));
/** Id tuỳ chọn: "" = không chọn. */
export const optIdField = z.string({ error: msg("err.choice") }).trim().max(40, msg("err.choice"));
export const intMin = (min: number) => z.number({ error: msg("err.number") }).int(msg("err.int")).min(min, min > 0 ? msg("err.min1") : msg("err.negative")).max(1_000_000, msg("err.tooLarge"));

export type ParseResult<T> = { ok: true; value: T } | { ok: false; fieldErrors: FieldErrors };

/** safeParse → giá trị hoặc lỗi theo ô (giữ lỗi đầu tiên của mỗi ô; khoá lạ của zod → "err.invalid"). */
export function parseWith<T>(schema: z.ZodType<T>, input: unknown): ParseResult<T> {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, value: r.data };
  const errors: FieldErrors = {};
  for (const issue of r.error.issues) {
    const path = issue.path.map(String).join(".") || "_form";
    if (path in errors) continue;
    errors[path] = issue.message.startsWith("err.") ? (issue.message as CommerceMsgKey) : "err.invalid";
  }
  return { ok: false, fieldErrors: errors };
}

/** "" → null (cột chữ tuỳ chọn). */
export const orNull = (v: string): string | null => (v === "" ? null : v);

/** "YYYY-MM-DD" → Date UTC 00:00 cho cột @db.Date; "" → null. */
export function ymdToDate(v: string): Date | null {
  return v ? new Date(`${v}T00:00:00.000Z`) : null;
}

/** Cột @db.Date → "YYYY-MM-DD" (null giữ null). */
export function dateToYmd(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

// ---------- Bộ lọc tab KOL / Video (URL) ----------

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";

export interface BookingFilterValue {
  customerId: string;
  projectId: string;
  picUserId: string;
  status: string;
  archived: boolean;
}

/** ?customer=&project=&pic=&status=&archived=1 — id sai dạng / trạng thái lạ → bỏ lọc đó. */
export function parseBookingFilter(params: Readonly<Record<string, string | string[] | undefined>>, statuses: readonly string[]): BookingFilterValue {
  const pick = (name: string) => {
    const v = one(params[name]);
    return ID_RE.test(v) ? v : "";
  };
  const status = one(params.status);
  return {
    customerId: pick("customer"),
    projectId: pick("project"),
    picUserId: pick("pic"),
    status: statuses.includes(status) ? status : "",
    archived: one(params.archived) === "1",
  };
}

export function isBookingFiltered(f: BookingFilterValue): boolean {
  return !!(f.customerId || f.projectId || f.picUserId || f.status);
}

/** Link bỏ lọc (giữ tab + "Hiện đã lưu trữ"). */
export function bookingClearHref(tab: string, f: BookingFilterValue): string {
  const qs = new URLSearchParams({ tab });
  if (f.archived) qs.set("archived", "1");
  return `/commerce?${qs}`;
}
