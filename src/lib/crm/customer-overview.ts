import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthzSession } from "@/lib/permissions";
import { CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { loadProjectMoney, viewerCanSeeMoney } from "@/lib/crm/customer-money";
import { readableProjectIds } from "@/lib/projects/project-access";
import { buildCustomerOverview, type CustomerOverview, type OverviewBrandInput } from "@/lib/crm/customer-overview-model";

// OGS-170 — loader DÙNG CHUNG của trang Overview (tab Tổng quan hồ sơ khách) và GET /api/v1/clients/:id/overview.
//  - Phạm vi: loadCustomerAccess (customerViewWhere + thành viên space CRM của khách). Khách ngoài phạm vi / không tồn tại → cùng 1 câu
//    CUSTOMER_NOT_FOUND (API trả 404).
//  - Dự án = dự án gắn khách (crm_customer_project). Dự án người xem không mở được (space khác / Riêng tư — readableProjectIds) vẫn tính
//    vào số tổng của khách, nhưng buildCustomerOverview gộp thành 1 dòng không id / mã / tên / Status HĐ (hiddenProjects).
//  - Nhãn: nhãn đang dùng của khách; cột Dự án = dự án của khách có việc gắn nhãn (work_item.brand_id) — việc là Epic của dự án hoặc việc
//    con trực tiếp của Epic đó (cùng cách gán việc vào dự án của tab Dự án & Việc).
//  - Số tiền: Giá trị HĐ ai xem khách cũng thấy; Đã thu / Còn phải thu / Ngân sách chỉ khi có money.collected.view (cắt ở
//    buildCustomerOverview — bỏ hẳn khoá).

export async function loadCustomerOverview(session: AuthzSession, customerId: unknown, spaceId?: string): Promise<CustomerOverview> {
  const access = await loadCustomerAccess(session, customerId);
  if (spaceId !== undefined && access.customer.spaceId !== spaceId) throw new ActionError(CUSTOMER_NOT_FOUND);
  const id = access.customer.id;
  const [customer, links, brands, canSee] = await Promise.all([
    db.crmCustomer.findUniqueOrThrow({ where: { id }, select: { id: true, code: true, name: true, spaceId: true } }),
    db.crmCustomerProject.findMany({
      where: { customerId: id },
      select: { project: { select: { id: true, projectCode: true, name: true, spaceId: true, approvedBudget: true } } },
    }),
    db.customerBrand.findMany({
      where: { customerId: id, archivedAt: null },
      select: { id: true, name: true, channels: true, industry: { select: { name: true } } },
    }),
    viewerCanSeeMoney(session.user.id),
  ]);
  const projects = links.map((l) => l.project);
  const projectIds = projects.map((p) => p.id);
  const brandIds = brands.map((b) => b.id);
  const [money, readable, brandProjects] = await Promise.all([
    loadProjectMoney(projectIds),
    readableProjectIds(session, projectIds),
    brandProjectIds(brandIds, projectIds),
  ]);
  const brandInputs: OverviewBrandInput[] = brands.map((b) => ({
    id: b.id,
    name: b.name,
    archived: false,
    industry: b.industry?.name ?? null,
    channels: b.channels,
    projectIds: [...(brandProjects.get(b.id) ?? [])],
  }));
  return buildCustomerOverview({
    customer,
    canSeeMoney: canSee,
    brands: brandInputs,
    projects: projects.map((p) => {
      const m = money.get(p.id);
      return {
        id: p.id,
        code: p.projectCode,
        name: p.name,
        spaceId: p.spaceId,
        canOpen: readable.has(p.id),
        approvedBudget: p.approvedBudget,
        contracts: m?.contracts ?? [],
        received: m?.received ?? 0,
        outstanding: m?.outstanding ?? 0,
      };
    }),
  });
}

/**
 * Nhãn → các dự án (trong `projectIds`) có việc gắn nhãn: Epic của dự án hoặc việc con trực tiếp của Epic đó. Dùng lại ở tab Tổng quan màn
 * Khách hàng (OGS-247 — clients-screen-server.ts).
 */
export async function brandProjectIds(brandIds: readonly string[], projectIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (brandIds.length === 0 || projectIds.length === 0) return out;
  const epics = await db.spaceProjectEpic.findMany({
    where: { projectId: { in: [...projectIds] } },
    select: { workItemId: true, projectId: true, workItem: { select: { brandId: true } } },
  });
  const add = (brandId: string | null, projectId: string | undefined) => {
    if (!brandId || !projectId || !brandIds.includes(brandId)) return;
    out.set(brandId, (out.get(brandId) ?? new Set<string>()).add(projectId));
  };
  for (const e of epics) add(e.workItem.brandId, e.projectId);
  if (epics.length === 0) return out;
  const projectOfEpic = new Map(epics.map((e) => [e.workItemId, e.projectId]));
  // Cặp (Epic cha, nhãn) khác nhau — groupBy để không phải đọc từng việc con.
  const children = await db.workItem.groupBy({
    by: ["parentId", "brandId"],
    where: { parentId: { in: [...projectOfEpic.keys()] }, brandId: { in: [...brandIds] } },
  });
  for (const c of children) add(c.brandId, c.parentId ? projectOfEpic.get(c.parentId) : undefined);
  return out;
}
