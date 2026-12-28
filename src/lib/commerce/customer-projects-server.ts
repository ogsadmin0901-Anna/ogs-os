import "server-only";
import { db } from "@/lib/db";
import { mergeCustomerProjects } from "@/lib/commerce/customer-project-model";

// OGS-356 — hàm chung lấy PRJ của khách (Client Studio V3 US0, dùng cho US1–US4): gộp 2 nguồn, bỏ trùng —
//  1. bảng nối crm_customer_project (dự án gắn khách),
//  2. phụ lục annexes.client_id → project_id (PRJ cấp từ phụ lục — OGS-177), kể cả dự án trỏ ngược về phụ lục (space_project.annex_id).
// KHÔNG kiểm quyền: nơi gọi phải đưa khách đã trong phạm vi người xem (loadClientRows) và tự lọc dự án người xem mở được
// (readableProjectWhere / readableProjectIds) trước khi hiện. Server-only, KHÔNG "use server".

/** PRJ (id dự án) của nhiều khách: customerId → danh sách projectId (không trùng; liên kết trước, phụ lục sau). */
export async function getCustomersProjects(customerIds: readonly string[]): Promise<Map<string, string[]>> {
  const ids = [...new Set(customerIds)];
  if (ids.length === 0) return new Map();
  const [links, annexes, issued] = await Promise.all([
    db.crmCustomerProject.findMany({
      where: { customerId: { in: ids } },
      select: { customerId: true, projectId: true },
      orderBy: [{ createdAt: "asc" }, { projectId: "asc" }],
    }),
    db.annex.findMany({
      where: { clientId: { in: ids }, projectId: { not: null } },
      select: { clientId: true, projectId: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.spaceProject.findMany({
      where: { annex: { is: { clientId: { in: ids } } } },
      select: { id: true, annex: { select: { clientId: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const merged = mergeCustomerProjects(
    links,
    annexes.map((a) => ({ customerId: a.clientId, projectId: a.projectId })),
    issued.flatMap((p) => (p.annex ? [{ customerId: p.annex.clientId, projectId: p.id }] : [])),
  );
  return new Map(Object.entries(merged));
}

/** PRJ (id dự án) của 1 khách — gộp crm_customer_project và phụ lục, bỏ trùng. */
export async function getCustomerProjects(customerId: string): Promise<string[]> {
  return (await getCustomersProjects([customerId])).get(customerId) ?? [];
}
