import "server-only";
import { db } from "@/lib/db";
import type { AuthzSession } from "@/lib/permissions";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { BRIEF_AGENT_MAX_CUSTOMERS, briefAgentFileName, briefAgentMarkdown, uniqueCustomerIds } from "@/lib/crm/customer-brief-model";

// Brief khách hàng (OGS-134) trong Bộ nhớ của việc cho agent (GET /api/agent/v1/memory/corp — src/lib/corp-memory/agent.ts).
// Khách "gắn việc" = cột khách của việc (CRM cũ) + bảng nối việc ↔ khách (OGS-61) + khách gắn dự án chứa việc (chỉ dự án bot xem được —
// ctx.projectId). Chỉ khách bot xem được theo customer-access (loadCustomerPolicy: thành viên space của khách hoặc ADMIN). Brief trống
// → không có file. Mỗi brief: markdown ≤ 8 000 ký tự + "(đã cắt)" (customer-brief-model.ts). File CHỈ ĐỌC — bot sửa brief không có đường.

export const BRIEF_AGENT_FOLDER = "Khách hàng";
/** Đọc tối đa chừng này khách gắn việc trước khi lọc quyền / brief trống. */
const LINK_SCAN_MAX = 30;

export interface CustomerBriefAgentFile {
  path: string;
  name: string;
  summary: string;
  contentMd: string;
  updatedAt: Date;
  /** Brief dài hơn 8 000 ký tự → đã cắt. */
  truncated: boolean;
}

export async function customerBriefFilesForTask(session: AuthzSession, task: { id: string; projectId: string | null }): Promise<CustomerBriefAgentFile[]> {
  const [item, projectLinks] = await Promise.all([
    db.workItem.findUnique({
      where: { id: task.id },
      select: { customerId: true, crmCustomerLinks: { select: { customerId: true }, orderBy: { createdAt: "asc" }, take: LINK_SCAN_MAX } },
    }),
    task.projectId
      ? db.crmCustomerProject.findMany({ where: { projectId: task.projectId }, select: { customerId: true }, orderBy: { createdAt: "asc" }, take: LINK_SCAN_MAX })
      : Promise.resolve([]),
  ]);
  const ids = uniqueCustomerIds(
    [item?.customerId, ...(item?.crmCustomerLinks ?? []).map((l) => l.customerId), ...projectLinks.map((l) => l.customerId)],
    LINK_SCAN_MAX,
  );
  if (ids.length === 0) return [];
  const customers = await db.crmCustomer.findMany({
    // OGS-170: + phạm vi xem khách theo vai trò (customerViewWhere — khách team khác / People → không có brief).
    where: { AND: [{ id: { in: ids }, brief: { isNot: null } }, customerViewWhere(session.user.workScope)] },
    select: { id: true, name: true, spaceId: true, brief: { select: { content: true, updatedAt: true, updatedBy: { select: { name: true } } } } },
  });
  const visibleSpaces = new Map<string, boolean>();
  for (const spaceId of new Set(customers.map((c) => c.spaceId))) {
    visibleSpaces.set(spaceId, (await loadCustomerPolicy(session, spaceId)) !== null);
  }
  const byId = new Map(customers.map((c) => [c.id, c]));
  const files: CustomerBriefAgentFile[] = [];
  for (const id of ids) {
    const c = byId.get(id);
    if (!c?.brief || !visibleSpaces.get(c.spaceId)) continue;
    const md = briefAgentMarkdown(c.brief.content);
    if (!md) continue;
    const name = briefAgentFileName(c.name);
    files.push({
      path: `${BRIEF_AGENT_FOLDER}/${name}`,
      name,
      summary: `Brief khách hàng ${c.name} (chỉ đọc — sửa ở hồ sơ khách trên OS)${c.brief.updatedBy?.name ? `, cập nhật bởi ${c.brief.updatedBy.name}` : ""}`,
      contentMd: md.contentMd,
      updatedAt: c.brief.updatedAt,
      truncated: md.truncated,
    });
    if (files.length >= BRIEF_AGENT_MAX_CUSTOMERS) break;
  }
  return files;
}
