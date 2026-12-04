import { Prisma } from "@prisma/client";

// Mã chứng từ CRM: KH000001 (khách hàng) · CD0001 (chiến dịch). Arena dùng bảng sales_counter (đã bỏ cùng phần Bán hàng);
// ở đây lấy số lớn nhất đang có trong đúng bảng + 1, giữ khoá advisory theo (space, tiền tố) tới hết transaction để hai
// người tạo cùng lúc không lấy trùng số. CHỈ gọi trong db.$transaction (interactive) — khoá nhả khi transaction kết thúc.

type Tx = Prisma.TransactionClient;

/** Tiền tố mã: KH khách hàng · CD chiến dịch gọi khách. */
export type CrmCodeKey = "KH" | "CD";

const CODE_DIGITS: Record<CrmCodeKey, number> = { KH: 6, CD: 4 };

/** Số thứ tự trong mã "KH000123" → 123; mã khác tiền tố / không phải số → null. */
export function codeNumber(code: string | null | undefined, key: CrmCodeKey): number | null {
  if (!code || !code.startsWith(key)) return null;
  const digits = code.slice(key.length);
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

/** Mã của số thứ tự `value`, vd formatCode("KH", 123) = "KH000123". */
export function formatCode(key: CrmCodeKey, value: number): string {
  return `${key}${String(value).padStart(CODE_DIGITS[key], "0")}`;
}

/** Mã kế tiếp, vd "KH000123" — trong transaction, khoá theo (space, tiền tố). */
export async function nextCode(tx: Tx, spaceId: string, key: CrmCodeKey): Promise<string> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`crm-code:${spaceId}:${key}`}))`;
  const pattern = `^${key}[0-9]+$`;
  const rows = key === "KH"
    ? await tx.$queryRaw<{ max: number | null }[]>`
        SELECT MAX(CAST(substr("code", ${key.length + 1}::int) AS BIGINT))::int AS "max"
        FROM "crm_customer" WHERE "spaceId" = ${spaceId} AND "code" ~ ${pattern}`
    : await tx.$queryRaw<{ max: number | null }[]>`
        SELECT MAX(CAST(substr("code", ${key.length + 1}::int) AS BIGINT))::int AS "max"
        FROM "crm_campaign" WHERE "spaceId" = ${spaceId} AND "code" ~ ${pattern}`;
  return formatCode(key, Number(rows[0]?.max ?? 0) + 1);
}
