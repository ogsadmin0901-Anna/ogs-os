"use server";

import { db } from "@/lib/db";
import { securityLevelWhere } from "@/lib/permissions";
import { requireSales } from "@/lib/sales/access";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { vnDateOnly } from "@/lib/vn-time";

// Chỉ số theo từng khách của space CRM (danh sách khách, xuất Excel): số deal đang mở + giá trị dự kiến,
// tương tác gần nhất (hoạt động chăm sóc / bình luận). Port phần CRM của arena getCustomerListMetrics
// (src/actions/sales/orders-customer.ts) — doanh thu / công nợ / lần mua cuối / sản phẩm đã bán đã bỏ cùng Bán hàng.
// Quyền: thành viên space CRM; deal chỉ đếm deal người xem thấy (security level).

export interface CustomerListMetric {
  openDeals: number;
  /** Σ giá trị dự kiến (dealValue) của deal đang mở. */
  expectedOpen: number;
  /** ISO — hoạt động chăm sóc / bình luận gần nhất; null = chưa có. */
  lastInteractionAt: string | null;
  /** OGS-57 — Việc tới hạn: lịch hẹn follow-up chưa xong, có hạn ≤ hôm nay + 7 ngày (gồm cả việc đã quá hạn). */
  dueTasks: number;
}

export interface CustomerListMetrics {
  /** Người xem có "sales.view" — false: cột Deal mở bị ẩn (customer-list-columns requiresSales). */
  salesVisible: boolean;
  byCustomer: Record<string, CustomerListMetric>;
}

const laterIso = (current: string | null, at: Date | null | undefined): string | null => {
  if (!at) return current;
  return !current || at.getTime() > Date.parse(current) ? at.toISOString() : current;
};

/** Việc tới hạn: hạn follow-up ≤ hôm nay + DUE_TASK_DAYS (ngày VN). */
const DUE_TASK_DAYS = 7;

/** Gộp theo customerId — 1 truy vấn mỗi loại cho cả space (không N+1). */
export async function getCustomerListMetrics(spaceId: string): Promise<CustomerListMetrics> {
  const access = await requireSales(spaceId);
  const sid = access.spaceId;
  const dueBy = vnDateOnly();
  dueBy.setUTCDate(dueBy.getUTCDate() + DUE_TASK_DAYS);
  const [stages, activityMax, commentMax, dueTasks] = await Promise.all([
    db.crmPipelineStage.findMany({ where: { spaceId: sid }, select: { id: true, name: true, phase: true } }),
    db.customerActivity.groupBy({ by: ["customerId"], where: { spaceId: sid }, _max: { occurredAt: true } }),
    db.comment.groupBy({ by: ["customerId"], where: { customer: { spaceId: sid } }, _max: { createdAt: true } }),
    db.customerActivity.groupBy({
      by: ["customerId"],
      where: { spaceId: sid, followUpDone: false, followUpAt: { not: null, lte: dueBy } },
      _count: { _all: true },
    }),
  ]);
  const closedStageIds = stages.filter((s) => dealOutcome("TODO", s.name, s.phase) !== "OPEN").map((s) => s.id);
  const openDeals = await db.workItem.groupBy({
    by: ["customerId"],
    where: {
      AND: [
        {
          spaceId: sid,
          customerId: { not: null },
          workItemType: { name: "Deal" },
          status: OPEN_STATUS,
          OR: [{ stageId: null }, { stageId: { notIn: closedStageIds.length ? closedStageIds : ["-"] } }],
        },
        securityLevelWhere(access.userId),
      ],
    },
    _count: { _all: true },
    _sum: { dealValue: true },
  });

  const out: Record<string, CustomerListMetric> = {};
  const get = (cid: string) => (out[cid] ??= { openDeals: 0, expectedOpen: 0, lastInteractionAt: null, dueTasks: 0 });
  for (const g of openDeals) {
    if (!g.customerId) continue;
    const m = get(g.customerId);
    m.openDeals = g._count._all;
    m.expectedOpen = Math.round(g._sum.dealValue ?? 0);
  }
  for (const g of dueTasks) get(g.customerId).dueTasks = g._count._all;
  for (const g of activityMax) get(g.customerId).lastInteractionAt = laterIso(get(g.customerId).lastInteractionAt, g._max.occurredAt);
  for (const g of commentMax) {
    if (!g.customerId) continue;
    get(g.customerId).lastInteractionAt = laterIso(get(g.customerId).lastInteractionAt, g._max.createdAt);
  }
  return { salesVisible: access.can("sales.view"), byCustomer: out };
}
