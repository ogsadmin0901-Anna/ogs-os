import { Prisma } from "@prisma/client";
import { customerNameLockKey, findDuplicateName, normalizeCustomerName, type NamedCustomer } from "@/lib/crm/customer-name";

// Kiểm trùng tên khách TRONG transaction (OGS-57) — dùng chung cho tạo khách, đổi tên (panel, trang khách, Sheet) và
// nhập file. Khoá advisory theo space giữ tới hết transaction: 2 người tạo cùng tên cùng lúc → người sau thấy khách của
// người trước và nhận lỗi trùng. Không có unique index (khách cũ có thể đã trùng nhau — giữ nguyên, không gộp).

type Tx = Prisma.TransactionClient;

/** Khoá kiểm trùng tên của space tới hết transaction (gọi lại trong cùng transaction không sao). */
export async function lockCustomerNames(tx: Tx, spaceId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${customerNameLockKey(spaceId)}))`;
}

/**
 * Khách khác (≠ `exceptId`) đã có cùng tên chuẩn hoá — null nếu không trùng. Trong transaction: gọi lockCustomerNames trước.
 * Khách cũ chưa có tên chuẩn hoá (chưa chạy file SQL OGS-57 → cột rỗng) vẫn được so, bằng tên tính lại ở đây.
 */
export async function findCustomerNameConflict(tx: Tx, spaceId: string, name: string, exceptId?: string): Promise<NamedCustomer | null> {
  const key = normalizeCustomerName(name);
  if (!key) return null;
  const rows = await tx.crmCustomer.findMany({
    where: { spaceId, normalizedName: { in: [key, ""] }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true, code: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  return findDuplicateName(name, rows, exceptId);
}
