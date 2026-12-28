"use server";

import type { ClientStatusValue } from "@/lib/crm/client-status-model";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { assertSalesId, requireSales, type SalesAccess, type SalesPermission } from "@/lib/sales/access";
import { vnDateOnly } from "@/lib/vn-time";
import { ActionError } from "@/lib/action-error";
import { customerCan } from "@/lib/crm/customer-permissions";
import { changeLogWhere } from "@/lib/crm/customer-change-log-where";
import { dealOutcome, type DealOutcome } from "@/lib/crm/deal-outcome";
import { canSetCustomerTeam } from "@/lib/tasks/work-view-model";
import { requireAuth } from "@/lib/require-auth";
import { canIssueProjects } from "@/lib/annexes/annex-server";
import { canDeleteClients } from "@/lib/crm/client-delete-server";

// Khách hàng là trung tâm (customer 360): thông tin + chỉ số deal / tương tác của 1 khách, danh sách deal của khách.
// Port phần CRM của arena src/actions/sales/orders-customer.ts — doanh thu / đã thu / công nợ / đơn hàng đã bỏ cùng Bán hàng.
// Quyền: THÀNH VIÊN space CRM (requireSales). Deal theo security level (không bypass ADMIN, như getWorkItem): deal bị ẩn
// không vào danh sách, số đếm, Σ dealValue. Mọi truy vấn gộp — không N+1.

export type { DealOutcome } from "@/lib/crm/deal-outcome";

export interface PersonRef {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface DealRef {
  id: string;
  /** "CRM-12" */
  key: string | null;
  title: string;
}

export interface Customer360 {
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    company: string | null;
    address: string | null;
    notes: string | null;
    tags: string | null;
    createdAt: string;
    owner: PersonRef | null;
    /** Mã CUS001 (OGS-57) / KH000001 (khách cũ); null = khách cũ chưa có mã. Chỉ Admin hệ thống đổi được (OGS-93). */
    code: string | null;
    /** OGS-57 — Ngành, Trạng thái hồ sơ (OGS-93: Mã cũ không còn hiện). */
    industry: { id: string; name: string } | null;
    profileStatus: { id: string; name: string; color: string | null } | null;
    leadSource: { id: string; name: string } | null;
    /** Nhóm khách hàng (EXC-2176) — null = chưa có nhóm. */
    customerGroup: { id: string; name: string } | null;
    /** OGS-174: nhóm phụ trách (team_id) — Manager / Staff chỉ mở khách gắn nhóm mình. null = chưa gắn nhóm. */
    team: { id: string; name: string } | null;
    /** OGS-169: trạng thái khách 5 giá trị + lý do hủy (giữ lại cả khi đã rời Đã hủy). */
    status: ClientStatusValue;
    cancelReason: string | null;
  };
  metrics: {
    /** Σ doanh thu dự kiến (dealValue) của deal đang mở. */
    expectedOpen: number;
    deals: Record<DealOutcome, number>;
    /** Tương tác gần nhất (hoạt động / bình luận), ISO. */
    lastInteractionAt: string | null;
  };
  /** Số mục cho badge tab: hoạt động, bình luận khách, lịch sử đổi thông tin, việc cần làm còn mở / quá hạn. */
  counts: { activities: number; comments: number; changes: number; openFollowUps: number; overdueFollowUps: number };
  /**
   * Quyền của người xem trên KHÁCH NÀY — chỉ để ẩn nút, server kiểm lại (src/lib/crm/customer-permissions.ts): sửa khách
   * + ghi hoạt động / việc cần làm (`edit`), xoá khách (`delete` — OGS-322: chỉ CEO V6.3), đổi người phụ trách (`reassign`), xoá hoạt động của
   * người khác ("customer.activity.delete"), tạo deal ("issue.create"), bình luận ("comment.create").
   */
  customerPermissions: {
    edit: boolean;
    delete: boolean;
    reassign: boolean;
    deleteOthersActivity: boolean;
    createDeal: boolean;
    /** OGS-142: nút "Tạo dự án" ở đầu hồ sơ — quyền tạo việc ở space của khách ("issue.create") + OGS-368 AC7: chỉ CEO / Tài chính
     *  (createProjectForCustomer kiểm lại). */
    createProject: boolean;
    comment: boolean;
    /** OGS-58: "customer.finance.view" — thấy / mở tab Hợp đồng & Thanh toán (trang kiểm ở server khi render). */
    financeView: boolean;
    /** OGS-59: "customer.billing.view" — thấy / sửa MST, tên xuất hoá đơn, địa chỉ thanh toán (server lọc dữ liệu). */
    billingView: boolean;
    /** OGS-93: Admin hệ thống — thấy nút đổi Mã KH (server kiểm lại ở changeCustomerCode). */
    changeCode: boolean;
    /** OGS-174: CEO / Admin gắn / đổi nhóm phụ trách (server kiểm lại ở setCustomerTeam). */
    setTeam: boolean;
  };
  permissions: SalesPermission[];
  me: PersonRef;
}

export interface CustomerDealRow extends DealRef {
  stage: { name: string; color: string } | null;
  status: string;
  outcome: DealOutcome;
  expectedValue: number | null;
  owner: PersonRef | null;
  createdAt: string;
  deadline: string | null;
}

/** Deal của khách mà người xem thấy (Mức bảo mật + bảng quyền V6.3 — SalesAccess.itemWhere). */
const DEAL_WHERE = (spaceId: string, customerId: string, itemWhere: Prisma.WorkItemWhereInput): Prisma.WorkItemWhereInput => ({
  AND: [{ spaceId, customerId, workItemType: { name: "Deal" } }, itemWhere],
});

const ymd = (d: Date) => d.toISOString().slice(0, 10);

const maxIso = (...dates: (Date | null | undefined)[]): string | null => {
  const t = Math.max(...dates.map((d) => (d ? d.getTime() : 0)));
  return t > 0 ? new Date(t).toISOString() : null;
};

async function requireCustomerInSpace(spaceId: string, customerId: string): Promise<{ access: SalesAccess; customerId: string }> {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const found = await db.crmCustomer.findFirst({ where: { AND: [{ id, spaceId: access.spaceId }, access.customerWhere] }, select: { id: true } });
  if (!found) throw new ActionError("Khách hàng không thuộc space này");
  return { access, customerId: id };
}

/** Header trang khách: thông tin + deal đang mở / thắng / thua + tương tác gần nhất + số mục các tab. */
export async function getCustomer360(spaceId: string, customerId: string): Promise<Customer360 | null> {
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findFirst({
    where: { AND: [{ id, spaceId: access.spaceId }, access.customerWhere] },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      company: true,
      address: true,
      notes: true,
      tags: true,
      createdAt: true,
      owner: { select: { id: true, name: true, avatarUrl: true } },
      code: true,
      industry: { select: { id: true, name: true } },
      profileStatus: { select: { id: true, name: true, color: true } },
      leadSource: { select: { id: true, name: true } },
      customerGroup: { select: { id: true, name: true } },
      team: { select: { id: true, name: true } },
      status: true,
      cancelReason: true,
    },
  });
  if (!customer) return null;
  const today = vnDateOnly();
  const [deals, lastActivity, lastComment, counts, canDelete, canIssue] = await Promise.all([
    db.workItem.findMany({
      where: DEAL_WHERE(access.spaceId, id, access.itemWhere),
      select: { status: true, dealValue: true, stage: { select: { name: true, phase: true } } },
    }),
    db.customerActivity.aggregate({ where: { customerId: id }, _max: { occurredAt: true } }),
    db.comment.aggregate({ where: { customerId: id }, _max: { createdAt: true } }),
    Promise.all([
      db.customerActivity.count({ where: { customerId: id } }),
      db.comment.count({ where: { customerId: id } }),
      db.customerChangeLog.count({ where: changeLogWhere(id, access.hasSpace("customer.billing.view")) }),
      db.customerActivity.count({ where: { customerId: id, followUpDone: false, followUpAt: { not: null } } }),
      db.customerActivity.count({ where: { customerId: id, followUpDone: false, followUpAt: { lt: today } } }),
    ]),
    // OGS-322: Xoá khách chỉ CEO V6.3 (không còn theo quyền "của mình / của người khác").
    requireAuth().then(canDeleteClients),
    // OGS-368 AC7: tạo dự án có Khách chỉ CEO / Tài chính (cùng quyền Cấp PRJ).
    requireAuth().then(canIssueProjects),
  ]);
  const dealCounts: Record<DealOutcome, number> = { OPEN: 0, WON: 0, LOST: 0 };
  let expectedOpen = 0;
  for (const d of deals) {
    const outcome = dealOutcome(d.status, d.stage?.name, d.stage?.phase);
    dealCounts[outcome] += 1;
    if (outcome === "OPEN") expectedOpen += d.dealValue ?? 0;
  }
  return {
    customer: { ...customer, createdAt: customer.createdAt.toISOString() },
    metrics: {
      expectedOpen: Math.round(expectedOpen),
      deals: dealCounts,
      lastInteractionAt: maxIso(lastActivity._max.occurredAt, lastComment._max.createdAt),
    },
    counts: { activities: counts[0], comments: counts[1], changes: counts[2], openFollowUps: counts[3], overdueFollowUps: counts[4] },
    customerPermissions: {
      ...customerCan(access.hasSpace, access.userId, customer.owner?.id),
      delete: canDelete,
      deleteOthersActivity: access.hasSpace("customer.activity.delete"),
      // OGS-174: Finance chỉ đọc hồ sơ khách — không tạo Deal từ hồ sơ.
      createDeal: access.hasSpace("issue.create") && !access.customerReadOnly,
      createProject: access.hasSpace("issue.create") && canIssue,
      comment: access.hasSpace("comment.create"),
      financeView: access.hasSpace("customer.finance.view"),
      billingView: access.hasSpace("customer.billing.view"),
      changeCode: access.isSystemAdmin,
      setTeam: canSetCustomerTeam(access.workScope, false),
    },
    permissions: access.permissions,
    me: { id: access.userId, name: access.userName },
  };
}

/** Mọi deal của khách (mới nhất trước, tối đa 500). */
export async function getCustomerDeals(spaceId: string, customerId: string): Promise<CustomerDealRow[]> {
  const { access, customerId: id } = await requireCustomerInSpace(spaceId, customerId);
  const deals = await db.workItem.findMany({
    where: DEAL_WHERE(access.spaceId, id, access.itemWhere),
    select: {
      id: true,
      title: true,
      taskNumber: true, taskCode: true,
      space: { select: { key: true } },
      status: true,
      dealValue: true,
      createdAt: true,
      deadline: true,
      stage: { select: { name: true, color: true, phase: true } },
      owner: { select: { id: true, name: true, avatarUrl: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return deals.map((d) => ({
    id: d.id,
    key: d.taskCode ?? null,
    title: d.title,
    stage: d.stage ? { name: d.stage.name, color: d.stage.color } : null,
    status: d.status,
    outcome: dealOutcome(d.status, d.stage?.name, d.stage?.phase),
    expectedValue: d.dealValue,
    owner: d.owner ?? d.assignee,
    createdAt: d.createdAt.toISOString(),
    deadline: d.deadline ? ymd(d.deadline) : null,
  }));
}
