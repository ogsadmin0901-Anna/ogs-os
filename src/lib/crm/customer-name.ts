// Tên khách chuẩn hoá + chặn trùng tên (OGS-57) — THUẦN (server, client, test). Dùng chung cho form Thêm / Sửa khách,
// Sheet, nhập Excel, nhập Sale Funnel. Chuẩn hoá: cắt khoảng trắng đầu / cuối, gộp nhiều khoảng trắng thành 1, chữ thường
// (giữ dấu tiếng Việt: "Công ty" ≠ "Cong ty"). Cùng công thức với file SQL prisma/sql/2026-12-08-ogs57-crm-customer-cus.sql.

/** "  Công ty   ABC " → "công ty abc". NFC trước để chữ có dấu gõ kiểu tổ hợp vẫn khớp. */
export function normalizeCustomerName(name: string): string {
  return name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Câu báo dưới ô Tên khi trùng: "Đã có khách tên này: CUS001 – Công ty ABC". */
export function duplicateNameMessage(other: { code: string | null; name: string }): string {
  return `Đã có khách tên này: ${other.code ? `${other.code} – ` : ""}${other.name.trim()}`;
}

/** Khoá advisory theo space khi kiểm trùng tên trong transaction (2 người tạo cùng tên cùng lúc → 1 người nhận lỗi). */
export const customerNameLockKey = (spaceId: string) => `crm-customer-name:${spaceId}`;

export interface NamedCustomer {
  id: string;
  code: string | null;
  name: string;
}

/**
 * Tra trùng tên trong 1 danh sách khách (bộ nhớ) — nhập file: khách đã có + dòng đã nhận trước trong file.
 * Trả khách trùng đầu tiên (khác `exceptId`), không có → null.
 */
export function findDuplicateName<T extends NamedCustomer>(name: string, list: Iterable<T>, exceptId?: string): T | null {
  const key = normalizeCustomerName(name);
  if (!key) return null;
  for (const c of list) if (c.id !== exceptId && normalizeCustomerName(c.name) === key) return c;
  return null;
}

/**
 * Đổi tên có cần kiểm trùng không: chỉ khi tên chuẩn hoá đổi. Đổi hoa thường / khoảng trắng của chính mình → không kiểm
 * (spec mục 9).
 */
export function nameKeyChanged(before: string, after: string): boolean {
  return normalizeCustomerName(before) !== normalizeCustomerName(after);
}

/** Độ dài tối đa cột normalizedName (VarChar(200)). */
export const NORMALIZED_NAME_MAX = 200;

/**
 * Tên chuẩn hoá cần ghi lại cho 1 khách cũ (script scripts/backfill-customer-normalized-name.ts — OGS-84): DB locale C làm lower()
 * của Postgres không hạ chữ hoa tiếng Việt ("CÔNG TY" → "cÔng ty") nên khác normalizeCustomerName. Trả null khi không cần ghi:
 * tên rỗng (bỏ qua) hoặc đã đúng (chạy lại nhiều lần không ghi gì thêm).
 */
export function normalizedNameFix(row: { name: string; normalizedName: string }): string | null {
  const next = normalizeCustomerName(row.name).slice(0, NORMALIZED_NAME_MAX);
  if (!next) return null;
  return next === row.normalizedName ? null : next;
}
