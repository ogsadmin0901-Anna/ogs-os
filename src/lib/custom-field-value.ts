// Kiểm + chuẩn hoá giá trị trường tuỳ chỉnh theo kiểu trường (work item / khách hàng). THUẦN — dùng chung cho
// src/actions/custom-fields.ts (sửa 1 ô) và Sheet khách hàng lưu theo lô (src/actions/crm-customer-sheet.ts, EXC-2027).
import type { CustomField } from "@prisma/client";
import { ActionError } from "@/lib/action-error";

/** Phần định nghĩa đủ để kiểm 1 giá trị (cả giá trị mặc định khi trường chưa được lưu). */
export type FieldShape = Pick<CustomField, "name" | "type" | "options">;

export const TEXTAREA_MAX = 5000;
export const VALUE_MAX = 1000;
const NUMBER_RE = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** options (JSON mảng chuỗi) → string[]; trống / hỏng → []. */
export function parseOptions(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

// ---------- Kiểm giá trị theo kiểu trường ----------

const invalidValue = (field: FieldShape, reason: string) => new ActionError(`Trường "${field.name}": ${reason}`);

function isCalendarDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const date = new Date(Date.UTC(y, mo, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo && date.getUTCDate() === d;
}

/** http(s) — nhận cả "example.com" (giao diện tự thêm https://, xem safeUrl ở customer-sidebar). */
function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** MULTI_SELECT: nhận "A,B" (giao diện) hoặc '["A","B"]' (JSON, dữ liệu seed). */
export function splitMulti(value: string): string[] {
  if (value.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim());
    } catch {
      // không phải JSON → tách theo dấu phẩy
    }
  }
  return value.split(",").map((v) => v.trim());
}

/** Mọi mục phải có trong options; lưu "A,B" (định dạng giao diện đọc), bỏ trùng. */
function normalizeMulti(field: FieldShape, value: string): string {
  const options = parseOptions(field.options);
  if (options.includes(value)) return value;
  const picked = [...new Set(splitMulti(value).filter(Boolean))];
  const unknown = picked.find((v) => !options.includes(v));
  if (unknown !== undefined) throw invalidValue(field, `"${unknown.slice(0, 60)}" không có trong danh sách chọn`);
  return picked.join(",");
}

/** Kiểm + chuẩn hoá giá trị theo kiểu trường ("" = xoá giá trị). Lỗi nêu rõ tên trường + lý do. */
export function normalizeFieldValue(field: FieldShape, raw: unknown): string {
  if (raw == null) return "";
  if (typeof raw !== "string") throw invalidValue(field, "giá trị không hợp lệ");
  const value = raw.trim();
  if (!value) return "";
  const max = field.type === "TEXTAREA" ? TEXTAREA_MAX : VALUE_MAX;
  if (value.length > max) throw invalidValue(field, `tối đa ${max} ký tự`);
  switch (field.type) {
    case "NUMBER":
      if (!NUMBER_RE.test(value) || !Number.isFinite(Number(value))) throw invalidValue(field, "phải là số");
      return value;
    case "DATE":
      if (!isCalendarDate(value)) throw invalidValue(field, "ngày không hợp lệ (định dạng YYYY-MM-DD)");
      return value;
    case "CHECKBOX":
      if (value !== "true" && value !== "false") throw invalidValue(field, "chỉ nhận true / false");
      return value;
    case "URL":
      if (!isWebUrl(value)) throw invalidValue(field, "đường dẫn không hợp lệ (cần http / https)");
      return value;
    case "SELECT":
      if (!parseOptions(field.options).includes(value)) throw invalidValue(field, `"${value.slice(0, 60)}" không có trong danh sách chọn`);
      return value;
    case "MULTI_SELECT":
      return normalizeMulti(field, value);
    default:
      // TEXT / TEXTAREA / USER (giao diện hiện nhập tự do) — chỉ giới hạn độ dài.
      return value;
  }
}
