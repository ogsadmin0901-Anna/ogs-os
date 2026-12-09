import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { humanUserWhere } from "@/lib/system-users";
import { vnParts } from "@/lib/vn-time";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { requireCommerceManage, requireCommerceView } from "@/lib/commerce/commerce-access";
import { ct } from "@/lib/commerce/commerce-i18n";
import { adsFacts, campaignTouchesMonth, monthBounds, monthKey, monthOptions, parseMonth, ymdOf } from "@/lib/commerce/ads-model";
import type {
  AdsCampaignRow,
  AdsCustomerOption,
  AdsFilterOptions,
  AdsFormOptions,
  AdsMetricRow,
  ChangeLogRow,
  CommerceFilter,
} from "@/lib/commerce/commerce-types";

// Loader Commerce (OGS-81) — server-only, đọc DB rồi tính sẵn ô tự tính (ads-model.ts). MỖI hàm export tự kiểm quyền trước khi đọc.
// Không phải server action (không lộ ra client / API / MCP).

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const numOrNull = (d: Prisma.Decimal | number | null | undefined): number | null => (d == null ? null : Number(d));

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";

/** Tháng hiện tại theo giờ VN, "YYYY-MM". */
export function currentVnMonth(): string {
  const p = vnParts();
  return monthKey(p.year, p.month);
}

/** Bộ lọc từ URL (?month=&customer=&pic=&archived=1). Sai định dạng → mặc định (tháng hiện tại, Tất cả). */
export function parseCommerceFilter(params: Record<string, string | string[] | undefined>): CommerceFilter {
  const month = one(params.month);
  const customer = one(params.customer);
  const pic = one(params.pic);
  return {
    month: parseMonth(month) ? month : currentVnMonth(),
    customerId: ID_RE.test(customer) ? customer : "",
    picUserId: ID_RE.test(pic) ? pic : "",
    archived: one(params.archived) === "1",
  };
}

const campaignInclude = {
  customer: { select: { id: true, name: true, spaceId: true } },
  project: { select: { id: true, name: true, projectCode: true, spaceId: true } },
  pic: { select: { id: true, name: true } },
  changeApprover: { select: { id: true, name: true } },
} satisfies Prisma.CommerceAdsCampaignInclude;

type CampaignWithRefs = Prisma.CommerceAdsCampaignGetPayload<{ include: typeof campaignInclude }>;

interface MetricSums {
  spent: number;
  revenue: number;
  orders: number;
  ordersNet: number | null;
}

async function metricSums(campaignIds: readonly string[]): Promise<Map<string, MetricSums>> {
  if (campaignIds.length === 0) return new Map();
  const groups = await db.commerceAdsMetric.groupBy({
    by: ["campaignId"],
    where: { campaignId: { in: [...campaignIds] } },
    _sum: { spendVnd: true, attributedRevenueVnd: true, ordersSuccess: true, ordersNetAfterReturn: true },
    _count: { ordersNetAfterReturn: true },
  });
  return new Map(
    groups.map((g) => [
      g.campaignId,
      {
        spent: num(g._sum.spendVnd),
        revenue: num(g._sum.attributedRevenueVnd),
        orders: g._sum.ordersSuccess ?? 0,
        ordersNet: g._count.ordersNetAfterReturn > 0 ? (g._sum.ordersNetAfterReturn ?? 0) : null,
      },
    ]),
  );
}

function toCampaignRow(c: CampaignWithRefs, sums: MetricSums | undefined): AdsCampaignRow {
  const budget = num(c.approvedBudgetVnd);
  const cpaThreshold = numOrNull(c.cpaThresholdVnd);
  const roasThreshold = numOrNull(c.roasThreshold);
  return {
    id: c.id,
    name: c.name,
    objective: c.objective,
    customer: c.customer ? { id: c.customer.id, name: c.customer.name, spaceId: c.customer.spaceId } : null,
    project: c.project ? { id: c.project.id, name: c.project.name, code: c.project.projectCode, spaceId: c.project.spaceId } : null,
    pic: c.pic,
    changeApprover: c.changeApprover,
    startDate: ymdOf(c.startDate),
    endDate: ymdOf(c.endDate),
    brief: c.brief,
    skuText: c.skuText,
    cpaThresholdVnd: cpaThreshold,
    roasThreshold,
    archived: c.archived,
    facts: adsFacts(budget, sums ?? { spent: 0, revenue: 0, orders: 0, ordersNet: null }, { cpa: cpaThreshold, roas: roasThreshold }),
  };
}

/** Bảng Media Ads theo bộ lọc: chiến dịch có khung chạy chạm tháng, đúng khách / PIC; mặc định ẩn chiến dịch đã lưu trữ. */
export async function loadAdsList(filter: CommerceFilter): Promise<{ rows: AdsCampaignRow[]; options: AdsFilterOptions; totalInMonth: number }> {
  await requireCommerceView();
  const m = parseMonth(filter.month)!;
  const { start, end } = monthBounds(m.year, m.month);
  const monthWhere: Prisma.CommerceAdsCampaignWhereInput = { startDate: { lte: end }, endDate: { gte: start } };
  const where: Prisma.CommerceAdsCampaignWhereInput = {
    AND: [
      monthWhere,
      filter.archived ? {} : { archived: false },
      filter.customerId ? { customerId: filter.customerId } : {},
      filter.picUserId ? { picUserId: filter.picUserId } : {},
    ],
  };
  const [campaigns, inMonth] = await Promise.all([
    db.commerceAdsCampaign.findMany({ where, include: campaignInclude, orderBy: [{ startDate: "desc" }, { name: "asc" }], take: 500 }),
    // Lựa chọn của ô lọc = khách / PIC có chiến dịch trong kỳ (không phụ thuộc lọc khách / PIC đang chọn).
    db.commerceAdsCampaign.findMany({
      where: { AND: [monthWhere, filter.archived ? {} : { archived: false }] },
      select: { customer: { select: { id: true, name: true } }, pic: { select: { id: true, name: true } } },
      take: 2000,
    }),
  ]);
  const sums = await metricSums(campaigns.map((c) => c.id));
  const customers = new Map<string, string>();
  const pics = new Map<string, string>();
  for (const c of inMonth) {
    if (c.customer) customers.set(c.customer.id, c.customer.name);
    if (c.pic) pics.set(c.pic.id, c.pic.name);
  }
  const p = vnParts();
  const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "vi");
  return {
    rows: campaigns.filter((c) => campaignTouchesMonth(c.startDate, c.endDate, m.year, m.month)).map((c) => toCampaignRow(c, sums.get(c.id))),
    totalInMonth: inMonth.length,
    options: {
      customers: [...customers].map(([value, label]) => ({ value, label })).sort(byName),
      pics: [...pics].map(([value, label]) => ({ value, label })).sort(byName),
      months: monthOptions({ year: p.year, month: p.month }, filter.month),
    },
  };
}

/**
 * Lựa chọn của form chiến dịch: khách gắn ≥ 1 dự án người dùng XEM được (readableProjectWhere) + các dự án đó; người (PIC, người duyệt)
 * = nhân viên thật đang hoạt động.
 */
export async function loadAdsFormOptions(): Promise<AdsFormOptions> {
  const { session } = await requireCommerceManage();
  const [links, users] = await Promise.all([
    db.crmCustomerProject.findMany({
      where: { project: await readableProjectWhere(session) },
      select: {
        customer: { select: { id: true, name: true, code: true } },
        project: { select: { id: true, name: true, projectCode: true, space: { select: { name: true } } } },
      },
      take: 5000,
    }),
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const customers = new Map<string, AdsCustomerOption>();
  for (const l of links) {
    const c = customers.get(l.customer.id) ?? { value: l.customer.id, label: `${l.customer.code ? `${l.customer.code} · ` : ""}${l.customer.name}`, projects: [] };
    c.projects.push({ value: l.project.id, label: `${l.project.projectCode ? `${l.project.projectCode} · ` : ""}${l.project.name} (${l.project.space.name})` });
    customers.set(l.customer.id, c);
  }
  const list = [...customers.values()].sort((a, b) => a.label.localeCompare(b.label, "vi"));
  for (const c of list) c.projects.sort((a, b) => a.label.localeCompare(b.label, "vi"));
  return { customers: list, users: users.map((u) => ({ value: u.id, label: u.name })) };
}

export interface AdsCampaignDetail {
  campaign: AdsCampaignRow;
  metrics: AdsMetricRow[];
  logs: ChangeLogRow[];
}

export async function loadAdsCampaignDetail(id: string): Promise<AdsCampaignDetail> {
  await requireCommerceView();
  const c = await db.commerceAdsCampaign.findUnique({ where: { id }, include: campaignInclude });
  if (!c) throw new ActionError(ct("msg.campaignNotFound"));
  const metrics = await db.commerceAdsMetric.findMany({
    where: { campaignId: id },
    include: { updatedBy: { select: { name: true } } },
    orderBy: { date: "desc" },
  });
  const metricDate = new Map(metrics.map((m) => [m.id, ymdOf(m.date)]));
  const logs = await db.commerceChangeLog.findMany({
    where: {
      OR: [
        { entityType: "ADS_CAMPAIGN", entityId: id },
        ...(metrics.length ? [{ entityType: "ADS_METRIC", entityId: { in: metrics.map((m) => m.id) } }] : []),
      ],
    },
    include: { user: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 500,
  });
  const sums = await metricSums([id]);
  return {
    campaign: toCampaignRow(c, sums.get(id)),
    metrics: metrics.map((m) => ({
      id: m.id,
      date: ymdOf(m.date),
      spendVnd: num(m.spendVnd),
      attributedRevenueVnd: num(m.attributedRevenueVnd),
      ordersSuccess: m.ordersSuccess,
      ordersNetAfterReturn: m.ordersNetAfterReturn,
      source: m.source,
      updatedBy: m.updatedBy?.name ?? null,
      updatedAt: m.updatedAt.toISOString(),
    })),
    logs: logs.map((l) => ({
      id: l.id,
      createdAt: l.createdAt.toISOString(),
      userName: l.user?.name ?? null,
      action: l.action,
      entityType: l.entityType,
      metricDate: l.entityType === "ADS_METRIC" ? (metricDate.get(l.entityId) ?? null) : null,
      field: l.field,
      oldValue: l.oldValue,
      newValue: l.newValue,
    })),
  };
}
