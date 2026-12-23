import "server-only";
import { db } from "@/lib/db";
import { PROJECT_IMPORT_KIND, type ProjectBatchView, type ProjectEntry, type ProjectImportSummary } from "@/lib/import/project-import-view";

// Đọc lô của màn Nhập dự án (OGS-112). KHÔNG kiểm quyền — chỉ gọi sau khi đã kiểm Admin (trang / server action / route tải báo cáo).

const EMPTY_TOTALS = { rows: 0, create: 0, error: 0 };

async function loadBatches(spaceId: string, code?: string): Promise<{ view: ProjectBatchView; entries: ProjectEntry[] }[]> {
  const rows = await db.importBatch.findMany({
    where: { kind: PROJECT_IMPORT_KIND, spaceId, ...(code ? { code } : {}) },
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
    const s = b.summary as unknown as ProjectImportSummary | null;
    return {
      view: {
        code: b.code,
        fileName: b.fileName ?? "",
        // Lô của màn này không bao giờ ở PENDING / CANCELLED (chỉ lô Nhập dữ liệu lần đầu — OGS-206).
        status: b.status as ProjectBatchView["status"],
        confirmedBy: (b.confirmedById && nameOf.get(b.confirmedById)) || b.createdBy,
        confirmedAt: (b.confirmedAt ?? b.startedAt).toISOString(),
        rolledBackBy: b.rolledBackById ? (nameOf.get(b.rolledBackById) ?? b.rolledBackById) : null,
        rolledBackAt: b.rolledBackAt?.toISOString() ?? null,
        crmSpace: s?.crmSpace?.label ?? "",
        totals: s?.totals ?? EMPTY_TOTALS,
        reconcile: s?.reconcile ?? { expected: 0, matched: 0 },
        counterAfter: s?.counterAfter ?? null,
      },
      entries: s?.entries ?? [],
    };
  });
}

/** Lô Nhập dự án của space (mới nhất trước). */
export async function loadProjectBatches(spaceId: string): Promise<ProjectBatchView[]> {
  return (await loadBatches(spaceId)).map((b) => b.view);
}

/** 1 lô + dự án nguồn của lô (báo cáo đối soát). Không có → null. */
export async function loadProjectBatchReport(spaceId: string, code: string): Promise<{ view: ProjectBatchView; entries: ProjectEntry[] } | null> {
  if (!code || code.length > 30) return null;
  return (await loadBatches(spaceId, code))[0] ?? null;
}

/** Space CRM chọn được (tra khách + danh mục dịch vụ). */
export function loadCrmSpaceOptions(): Promise<{ id: string; label: string }[]> {
  return db.space
    .findMany({ where: { type: "CRM" }, select: { id: true, key: true, name: true }, orderBy: [{ key: "asc" }, { id: "asc" }] })
    .then((rows) => rows.map((s) => ({ id: s.id, label: `${s.key} – ${s.name}` })));
}
