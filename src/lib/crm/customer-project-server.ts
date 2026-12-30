import "server-only";
import type { Prisma } from "@prisma/client";
import { projectChatMemberIds, projectChatName } from "@/lib/projects/project-chat-model";
import { nextProjectCode } from "@/lib/projects/project-code";
import { projectMemberIds } from "@/lib/projects/project-visibility";
import { handoverProjectPatch, type DealChannel, type HandoverValues } from "@/lib/crm/deal-model";

// OGS-142: lõi tạo "Dự án của khách" (bản ghi Project mã PRJ) trong space CRM của khách ("Clients") — dùng chung cho nút "Tạo dự án"
// ở hồ sơ khách (src/actions/crm-customer-work.ts) và deal chuyển sang Thắng (src/lib/crm/deal-server.ts). Tách từ phần tạo mới của
// luồng bàn giao deal cũ (runHandover). Người gọi ĐÃ kiểm quyền (tạo việc ở space của khách) + PIC là thành viên space.

type Tx = Prisma.TransactionClient;

export interface CustomerProjectInput {
  /** Space CRM của khách (Clients) — dự án luôn nằm ở đây. */
  spaceId: string;
  name: string;
  createdById: string;
  ownerId: string | null;
  /** Ngày bắt đầu (UTC-midnight của ngày VN, cột @db.Date). */
  startDate: Date | null;
  /** Khách gắn với dự án (tab "Dự án & Việc"); null = không gắn (deal chưa có khách). */
  customerId: string | null;
  serviceCategoryId?: string | null;
  channel?: DealChannel | null;
  /** NMV / ngân sách / kỳ đo chép từ deal (chỉ trường có giá trị). */
  dealValues?: HandoverValues;
  /**
   * OGS-368: false = KHÔNG cấp mã PRJ (projectCode = null). Deal chuyển Thắng tạo dự án không mã — mã PRJ chỉ cấp theo luật báo giá CEO
   * duyệt + email khách đồng ý (project-issue-store.ts). Mặc định true.
   */
  issueCode?: boolean;
}

export interface CreatedCustomerProject {
  id: string;
  name: string;
  spaceId: string;
  projectCode: string | null;
}

/**
 * Tạo dự án trong 1 transaction có sẵn: mã PRJ kế tiếp (nextProjectCode — bộ đếm theo space, không lùi; issueCode = false thì không cấp), người tham gia = người tạo +
 * PIC, nhóm chat riêng của dự án (như createProject — EXC-1561), dòng nối khách ↔ dự án. Lỗi bất kỳ → cả transaction huỷ.
 */
export async function createCustomerProject(tx: Tx, input: CustomerProjectInput): Promise<CreatedCustomerProject> {
  const patch = input.dealValues ? handoverProjectPatch(input.dealValues) : {};
  const project = await tx.spaceProject.create({
    data: {
      spaceId: input.spaceId,
      name: input.name,
      projectCode: input.issueCode === false ? null : await nextProjectCode(tx, input.spaceId),
      startDate: input.startDate,
      ownerId: input.ownerId,
      createdById: input.createdById,
      visibility: "PUBLIC",
      serviceCategoryId: input.serviceCategoryId ?? null,
      channel: input.channel ?? null,
      ...(patch.nmvTarget !== undefined ? { nmvTarget: patch.nmvTarget } : {}),
      ...(patch.approvedBudget !== undefined ? { approvedBudget: patch.approvedBudget, budgetCurrency: patch.budgetCurrency } : {}),
      ...(patch.measureFrom ? { measureFrom: new Date(`${patch.measureFrom}T00:00:00Z`) } : {}),
      ...(patch.measureTo ? { measureTo: new Date(`${patch.measureTo}T00:00:00Z`) } : {}),
      members: { createMany: { data: projectMemberIds([], input.ownerId, input.createdById).map((userId) => ({ userId })) } },
    },
    select: { id: true, name: true, spaceId: true, projectCode: true },
  });
  await tx.chatChannel.create({
    data: {
      name: projectChatName(input.name),
      type: "PRIVATE",
      kind: "project",
      createdById: input.createdById,
      projectId: project.id,
      members: { createMany: { data: projectChatMemberIds(input.createdById, input.ownerId).map((userId) => ({ userId })) } },
    },
    select: { id: true },
  });
  if (input.customerId) {
    await tx.crmCustomerProject.create({ data: { customerId: input.customerId, projectId: project.id, createdById: input.createdById } });
  }
  return project;
}
