import { Prisma } from "@prisma/client";

// Mã chứng từ CRM: CUS001 (khách hàng, OGS-57) · CD0001 (chiến dịch). Khách cũ giữ mã KH000001 (không cấp lại).
// - Chiến dịch: lấy số lớn nhất đang có trong bảng + 1, giữ khoá advisory theo (space, tiền tố) tới hết transaction.
// - Khách hàng (OGS-57): bộ đếm riêng crm_code_counter (space, "CUS") — CHỈ TĂNG, xoá khách không trả số về. Tăng bằng
//   1 lệnh UPSERT (khoá dòng tới hết transaction) nên 2 người tạo cùng lúc không lấy trùng số.
// CHỈ gọi trong db.$transaction (interactive) — khoá nhả khi transaction kết thúc.

type Tx = Prisma.TransactionClient;

/** Tiền tố mã: CUS khách hàng (mới) · KH khách hàng (cũ, chỉ đọc) · CD chiến dịch gọi khách. */
export type CrmCodeKey = "CUS" | "KH" | "CD";

const CODE_DIGITS: Record<CrmCodeKey, number> = { CUS: 3, KH: 6, CD: 4 };

/** Tiền tố mã khách mới (OGS-57). */
export const CUSTOMER_CODE_KEY = "CUS" as const;

/** Số thứ tự trong mã "KH000123" → 123; mã khác tiền tố / không phải số → null. */
export function codeNumber(code: string | null | undefined, key: CrmCodeKey): number | null {
  if (!code || !code.startsWith(key)) return null;
  const digits = code.slice(key.length);
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

/** Mã của số thứ tự `value`, vd formatCode("CUS", 6) = "CUS006", formatCode("CUS", 1000) = "CUS1000". */
export function formatCode(key: CrmCodeKey, value: number): string {
  return `${key}${String(value).padStart(CODE_DIGITS[key], "0")}`;
}

/** Mã chiến dịch kế tiếp, vd "CD0012" — trong transaction, khoá theo (space, tiền tố). */
export async function nextCode(tx: Tx, spaceId: string, key: "CD"): Promise<string> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`crm-code:${spaceId}:${key}`}))`;
  const pattern = `^${key}[0-9]+$`;
  const rows = await tx.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(CAST(substr("code", ${key.length + 1}::int) AS BIGINT))::int AS "max"
    FROM "crm_campaign" WHERE "spaceId" = ${spaceId} AND "code" ~ ${pattern}`;
  return formatCode(key, Number(rows[0]?.max ?? 0) + 1);
}

/** Số lần thử tối đa khi số vừa cấp đã có khách dùng (mã CUS do file / hệ thống cũ đặt tay). */
const CUSTOMER_CODE_ATTEMPTS = 50;

/**
 * Mã khách mới kế tiếp "CUS006" (OGS-57) — dùng chung cho form Thêm khách, nhập Excel, nhập Sale Funnel.
 * Bộ đếm chưa có (space mới / chưa chạy file SQL) → bắt đầu từ số CUS lớn nhất đang có trong space. Số đã có khách dùng
 * → bỏ qua, lấy số sau (bộ đếm vẫn chỉ tăng).
 */
export async function nextCustomerCode(tx: Tx, spaceId: string): Promise<string> {
  const key = CUSTOMER_CODE_KEY;
  const pattern = `^${key}[0-9]+$`;
  for (let i = 0; i < CUSTOMER_CODE_ATTEMPTS; i++) {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
      VALUES (
        ${spaceId}, ${key},
        COALESCE((SELECT MAX(CAST(substr("code", ${key.length + 1}::int) AS BIGINT))::int FROM "crm_customer"
                  WHERE "spaceId" = ${spaceId} AND "code" ~ ${pattern}), 0) + 1,
        now()
      )
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = "crm_code_counter"."value" + 1, "updatedAt" = now()
      RETURNING "value"`;
    const code = formatCode(key, Number(rows[0].value));
    const taken = await tx.crmCustomer.findFirst({ where: { spaceId, code }, select: { id: true } });
    if (!taken) return code;
  }
  throw new Error("Không cấp được mã khách — thử lại");
}
