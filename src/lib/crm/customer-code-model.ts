import { codeNumber, CUSTOMER_CODE_KEY } from "@/lib/crm/codes";

// Đổi Mã KH (OGS-93) — luật THUẦN, dùng chung cho action (src/actions/crm.ts changeCustomerCode), lõi ghi DB
// (customer-code-change.ts) và hộp thoại trên hồ sơ khách. Chỉ Admin hệ thống đổi được; mã mới đúng dạng CUS + 3 chữ số
// (CUS1000 trở lên chưa hỗ trợ — G4), không trùng khách nào trong space (G5).

/** Mã KH mới hợp lệ: "CUS" + đúng 3 chữ số. */
export const CUSTOMER_CODE_PATTERN = /^CUS\d{3}$/;
/** Tên trường trong Lịch sử thay đổi — hiện "Mã KH: CUS004 → CUS001". */
export const CUSTOMER_CODE_FIELD = "code";

export const CUSTOMER_CODE_ADMIN_ONLY = "Chỉ Admin hệ thống được đổi Mã KH";
export const CUSTOMER_CODE_FORMAT_ERROR = "Mã KH phải có dạng CUS + 3 chữ số, VD CUS001";
/** Cùng câu với CUSTOMER_NOT_FOUND (customer-access.ts — file server-only nên không import vào đây). */
export const CUSTOMER_CODE_NOT_FOUND = "Khách hàng không tồn tại hoặc đã bị xoá";
export const CUSTOMER_CODE_SAME = "Mã mới giống mã hiện tại — nhập mã khác";

/** Mã gõ vào → bỏ khoảng trắng 2 đầu, viết hoa ("cus001 " → "CUS001"); không phải chuỗi → "". */
export function normalizeCustomerCodeInput(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

/** Lỗi định dạng của mã (đã chuẩn hoá) — null = đúng dạng. */
export function customerCodeFormatError(code: string): string | null {
  return CUSTOMER_CODE_PATTERN.test(code) ? null : CUSTOMER_CODE_FORMAT_ERROR;
}

/** Mã đã có khách khác giữ — nêu tên khách đó (AC3). */
export function customerCodeTakenMessage(code: string, holderName: string): string {
  return `Mã ${code} đang thuộc khách "${holderName}" — đổi mã hoặc xoá khách đó trước`;
}

/**
 * Bộ đếm CUS sau khi đổi mã = max(bộ đếm hiện tại, số CUS lớn nhất đang có) — không bao giờ lùi (AC5). Cùng phép tính với
 * câu SQL GREATEST trong customer-code-db.ts (bộ đếm chưa có → coi là 0).
 */
export function raisedCustomerCounter(current: number | null | undefined, codes: readonly (string | null | undefined)[]): number {
  let max = current ?? 0;
  for (const code of codes) {
    const n = codeNumber(code, CUSTOMER_CODE_KEY);
    if (n !== null && n > max) max = n;
  }
  return max;
}
