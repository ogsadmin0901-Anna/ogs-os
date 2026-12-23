import "server-only";
import { db } from "@/lib/db";
import { CUSTOMER_IMPORT_KIND, type CustomerBatchView, type CustomerImportSummary, type ReferenceEntry } from "@/lib/import/customer-import-view";

// Đọc lô của màn Nhập khách (OGS-92). KHÔNG kiểm quyền — chỉ gọi sau khi đã kiểm Admin (server action / route tải báo cáo).

const EMPTY_TOTALS = { rows: 0, customers: 0, create: 0, skip: 0, error: 0 };

/** Lô Nhập khách của space (mới nhất trước); `code` → chỉ lô đó. Kèm danh sách khách nguồn của lô (cho báo cáo). */
async function loadBatches(spaceId: string, code?: string): Promise<{ view: CustomerBatchView; entries: ReferenceEntry[] }[]> {
  const rows = await db.importBatch.findMany({
    where: { kind: CUSTOMER_IMPORT_KIND, spaceId, ...(code ? { code } : {}) },
    select: {
      code: true, status: true, fileName: true, createdBy: true, confirmedById: true, confirmedAt: true, startedAt: true,
      rolledBackById: true, rolledBackAt: true, summary: true,
    },
    orderBy: { startedAt: "desc" },
    take: 100,
  });
  const userIds = [...new Set(rows.flatMap((r) => [r.confirmedById, r.rolledBackById]).filter((x): x is string => !!x))];
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, username: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name || u.username]));
  return rows.map((b) => {
    const s = b.summary as unknown as CustomerImportSummary | null;
    return {
      view: {
        code: b.code,
        fileName: b.fileName ?? "",
        // Lô của màn này (kind CUSTOMERS_ONLY) không bao giờ ở PENDING / CANCELLED (chỉ lô Nhập dữ liệu lần đầu — OGS-206).
        status: b.status as CustomerBatchView["status"],
        confirmedBy: (b.confirmedById && nameOf.get(b.confirmedById)) || b.createdBy,
        confirmedAt: (b.confirmedAt ?? b.startedAt).toISOString(),
        rolledBackBy: b.rolledBackById ? (nameOf.get(b.rolledBackById) ?? b.rolledBackById) : null,
        rolledBackAt: b.rolledBackAt?.toISOString() ?? null,
        totals: s?.totals ?? EMPTY_TOTALS,
      },
      entries: s?.entries ?? [],
    };
  });
}

export async function loadCustomerBatches(spaceId: string): Promise<CustomerBatchView[]> {
  return (await loadBatches(spaceId)).map((b) => b.view);
}

/** 1 lô + khách nguồn của lô (báo cáo đối soát). Không có → null. */
export async function loadCustomerBatchReport(spaceId: string, code: string): Promise<{ view: CustomerBatchView; entries: ReferenceEntry[] } | null> {
  if (!code || code.length > 30) return null;
  return (await loadBatches(spaceId, code))[0] ?? null;
}
