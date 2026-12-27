"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireSales, type SalesAccess } from "@/lib/sales/access";
import { parseInput } from "@/lib/validations/goal";
import { vnDateFromYMD } from "@/lib/vn-time";
import { vnToday, vnYmd, type Ymd } from "@/lib/calendar-time";
import { bucketOf } from "@/lib/sales/report-buckets";
import { personColor } from "@/lib/crm/lead-sources";
import { phaseOf, type LeadPhase } from "@/lib/crm/lead-phase";
import { clampStartYear } from "@/lib/company-start";
import {
  assembleLeadReport,
  isLeadPeriod,
  isYmd,
  leadRange,
  leadReportRange,
  NONE_KEY,
  OTHER_KEY,
  type LeadDealRow,
  type LeadEntity,
  type LeadReport,
  type LeadReportFilters,
} from "@/lib/crm/lead-report";

// Dashboard Khai thác khách hàng (Reports → Khai thác KH) — docs/specs/CRM-lead-dashboard.md 7.5.
// Xem: thành viên space CRM (global ADMIN luôn được). Chỉ tính deal người xem thấy được (security level, không bypass ADMIN).
// Dịch vụ = Service Category của deal (WorkItem.serviceCategoryId — OGS-100), Gross Profit = số trên deal (WorkItem.profit). Bản arena còn lấy
// GP từ đơn hàng / dòng sản phẩm dự kiến — phần đó đã bỏ cùng Bán hàng.

const DEAL_TYPE = "Deal";
const MAX_ROWS = 50_000;

const idList = z.array(z.string().min(1).max(120)).max(100);
const ymdOrNull = z.string().refine(isYmd, "Ngày không hợp lệ").nullable().default(null);
const filtersSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  period: z.string().refine(isLeadPeriod, "Kỳ không hợp lệ"),
  /** Kỳ "Tùy chọn" (OGS-100). */
  from: ymdOrNull,
  to: ymdOrNull,
  granularity: z.enum(["week", "month"]),
  /** Dịch vụ của deal (OGS-100 — thay Product line). */
  serviceIds: idList.default([]),
  sourceIds: idList,
  leadByIds: idList,
});

/** Deal của space, trong kỳ (Ngày nhận lead; trống → ngày tạo), thoả lọc dịch vụ / nguồn / người, người xem thấy được. */
function dealWhere(spaceId: string, viewerWhere: Prisma.WorkItemWhereInput, f: LeadReportFilters, from: Ymd, to: Ymd): Prisma.WorkItemWhereInput {
  const start = vnDateFromYMD(from);
  const end = vnDateFromYMD(to);
  const createdFrom = new Date(`${from}T00:00:00+07:00`);
  const createdTo = new Date(Date.parse(`${to}T00:00:00+07:00`) + 86_400_000);
  const and: Prisma.WorkItemWhereInput[] = [
    viewerWhere,
    { OR: [{ leadDate: { gte: start, lte: end } }, { leadDate: null, createdAt: { gte: createdFrom, lt: createdTo } }] },
  ];
  const named = (ids: string[]) => ids.filter((x) => x !== NONE_KEY);
  const withNone = (ids: string[], field: "serviceCategoryId" | "leadSourceId" | "leadById"): Prisma.WorkItemWhereInput => {
    const inList: Prisma.WorkItemWhereInput = { [field]: { in: named(ids) } };
    return ids.includes(NONE_KEY) ? { OR: [{ [field]: null }, inList] } : inList;
  };
  if (f.serviceIds.length) and.push(withNone(f.serviceIds, "serviceCategoryId"));
  if (f.sourceIds.length) and.push(withNone(f.sourceIds, "leadSourceId"));
  if (f.leadByIds.length) and.push(withNone(f.leadByIds, "leadById"));
  return { spaceId, workItemType: { name: DEAL_TYPE }, AND: and };
}

const DEAL_SELECT = {
  id: true,
  leadDate: true,
  createdAt: true,
  stageId: true,
  stage: { select: { name: true, phase: true, color: true } },
  profit: true,
  leadSourceId: true,
  leadById: true,
  serviceCategoryId: true,
  qualifiedAt: true,
  wonAt: true,
  lostAt: true,
  title: true,
  taskNumber: true,
  space: { select: { key: true } },
  customer: { select: { name: true } },
  leadSource: { select: { name: true } },
  leadBy: { select: { name: true } },
} as const;

type DealRecord = Prisma.WorkItemGetPayload<{ select: typeof DEAL_SELECT }>;

interface LoadedDeal {
  deal: DealRecord;
  row: LeadDealRow;
}

/** Deal của kỳ thoả bộ lọc. */
async function loadLeadRows(access: SalesAccess, f: LeadReportFilters, from: Ymd, to: Ymd): Promise<LoadedDeal[]> {
  const deals = await db.workItem.findMany({ where: dealWhere(access.spaceId, access.itemWhere, f, from, to), select: DEAL_SELECT, take: MAX_ROWS });
  return deals.map((d) => ({ deal: d, row: toRow(d) }));
}

function toRow(d: DealRecord): LeadDealRow {
  const phase = phaseOf(d.stage?.phase);
  return {
    leadDate: d.leadDate ? d.leadDate.toISOString().slice(0, 10) : vnYmd(d.createdAt),
    phase,
    stageId: d.stageId,
    profit: d.profit,
    sourceId: d.leadSourceId,
    leadById: d.leadById,
    serviceId: d.serviceCategoryId,
    qualified: d.qualifiedAt != null || phase === "QUALIFIED" || phase === "WON",
    won: phase === "WON" || (d.wonAt != null && d.lostAt == null && phase !== "LOST"),
  };
}

async function loadEntities(spaceId: string) {
  const [stages, sources, members] = await Promise.all([
    db.crmPipelineStage.findMany({ where: { spaceId }, select: { id: true, name: true, phase: true }, orderBy: { order: "asc" } }),
    db.crmLeadSource.findMany({ where: { spaceId }, select: { id: true, name: true, color: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.spaceMember.findMany({ where: { spaceId }, select: { user: { select: { id: true, name: true } } }, orderBy: { user: { name: "asc" } } }),
  ]);
  const sourceMap = new Map<string, LeadEntity>(sources.map((s) => [s.id, s]));
  // Màu người theo thứ tự tên cố định của thành viên (không theo hạng).
  const people = new Map<string, LeadEntity>(members.map((m, i) => [m.user.id, { id: m.user.id, name: m.user.name, color: personColor(i) }]));
  return { stages, sourceMap, people };
}

/** Người mang lead về đã rời space vẫn hiện đúng tên (màu nối tiếp sau thành viên). */
async function addMissingPeople(people: Map<string, LeadEntity>, ids: (string | null)[]): Promise<void> {
  const missing = [...new Set(ids.filter((id): id is string => !!id && !people.has(id)))];
  if (missing.length === 0) return;
  const users = await db.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  users.forEach((u, i) => people.set(u.id, { id: u.id, name: `${u.name} (ngoài space)`, color: personColor(people.size + i) }));
}

/** Dịch vụ của space (ô lọc "Dịch vụ") — mục đã ngừng dùng vẫn có để lọc deal cũ. */
export interface LeadServiceOption {
  id: string;
  name: string;
  active: boolean;
}

export async function getLeadReport(
  spaceId: string,
  filters: LeadReportFilters,
): Promise<LeadReport & { years: number[]; customersWithoutDeal: number; services: LeadServiceOption[] }> {
  const access = await requireSales(spaceId);
  const parsed = parseInput(filtersSchema, filters) as LeadReportFilters;
  // OGS-286: không xem năm trước 2026 (deal cũ là dữ liệu thử — vẫn trong DB).
  const f: LeadReportFilters = { ...parsed, year: clampStartYear(parsed.year) };
  const today = vnToday();
  const range = leadReportRange(f, today) ?? leadRange(Number(today.slice(0, 4)), "year", today)!;
  const [items, entities, oldest, customersWithoutDeal, services] = await Promise.all([
    loadLeadRows(access, f, range.from, range.to),
    loadEntities(access.spaceId),
    db.workItem.findFirst({
      where: { AND: [{ spaceId: access.spaceId, workItemType: { name: DEAL_TYPE } }, access.itemWhere] },
      select: { createdAt: true, leadDate: true },
      orderBy: { createdAt: "asc" },
    }),
    // OGS-100: khách của space chưa có deal nào (người xem thấy được) — dòng nhắc dưới thẻ "Số lượng Lead" (1 lead = 1 deal).
    db.crmCustomer.count({
      where: { spaceId: access.spaceId, workItems: { none: { AND: [{ workItemType: { name: DEAL_TYPE } }, access.itemWhere] } } },
    }),
    db.crmServiceCategory.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
  ]);
  await addMissingPeople(entities.people, items.map((x) => x.deal.leadById));
  const report = assembleLeadReport({
    rows: items.map((x) => x.row),
    from: range.from,
    to: range.to,
    granularity: f.granularity,
    stages: entities.stages,
    sources: entities.sourceMap,
    people: entities.people,
  });
  const thisYear = Number(today.slice(0, 4));
  // Ô Năm: từ năm của deal cũ nhất tới năm nay, nhưng không trước 2026 (OGS-286 — luôn ẩn năm cũ kể cả khi có deal cũ).
  const firstYear = clampStartYear(Math.min(thisYear, oldest ? Number(vnYmd(oldest.leadDate ?? oldest.createdAt).slice(0, 4)) : thisYear, f.year));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);
  return { ...report, years, customersWithoutDeal, services };
}

// ========== Danh sách deal của 1 đoạn cột (drawer) ==========

const segmentSchema = z.object({
  /** "" = cả kỳ (biểu đồ Top: mỗi nguồn / người 1 cột tổng). */
  bucket: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  kind: z.enum(["phase", "source", "person"]),
  key: z.string().min(1).max(120),
  /** Biểu đồ Top: "won" = GP đã chốt, "open" = GP chưa chốt (Lead + Qualified). */
  part: z.enum(["won", "open", "all"]).optional(),
});

export interface LeadDealItem {
  id: string;
  key: string | null;
  title: string;
  customer: string | null;
  source: string | null;
  leadBy: string | null;
  stage: string | null;
  /** Màu của Pipeline Stage (OGS-124) — chip cùng màu với kanban / trạng thái khách. */
  stageColor: string | null;
  phase: LeadPhase;
  /** Gross Profit trên deal. */
  profit: number | null;
  leadDate: Ymd;
}

export async function getLeadSegmentDeals(
  spaceId: string,
  filters: LeadReportFilters,
  segment: { bucket: string; kind: "phase" | "source" | "person"; key: string; part?: "won" | "open" | "all" },
): Promise<LeadDealItem[]> {
  const access = await requireSales(spaceId);
  const f = parseInput(filtersSchema, filters) as LeadReportFilters;
  const s = parseInput(segmentSchema, segment);
  const today = vnToday();
  const range = leadReportRange(f, today);
  if (!range) return [];
  const items = await loadLeadRows(access, f, range.from, range.to);
  const inBucket = s.bucket ? items.filter((x) => bucketOf(x.row.leadDate, range.from, f.granularity) === s.bucket) : items;
  let picked = inBucket;
  if (s.kind === "phase") picked = inBucket.filter((x) => x.row.phase === s.key);
  else if (!s.bucket) {
    // Cả kỳ, đúng 1 nguồn / người (NONE_KEY = chưa gán); part tách GP đã chốt / chưa chốt.
    const keyOf = (r: LeadDealRow) => (s.kind === "source" ? r.sourceId : r.leadById);
    picked = inBucket.filter(({ row }) => {
      const k = keyOf(row);
      if (s.key === NONE_KEY ? k : k !== s.key) return false;
      if (s.part === "won") return row.phase === "WON";
      if (s.part === "open") return row.phase === "LEAD" || row.phase === "QUALIFIED";
      if (s.part === "all") return true; // cột "Số lead" — gồm cả Lost
      return row.phase !== "LOST";
    });
  } else {
    // Cùng cách gom như dashboard: top N theo GP để biết thực thể nào thuộc "Khác".
    const keyOf = (r: LeadDealRow) => (s.kind === "source" ? r.sourceId : r.leadById);
    const entities = await loadEntities(access.spaceId);
    await addMissingPeople(entities.people, items.map((x) => x.deal.leadById));
    const report = assembleLeadReport({
      rows: items.map((x) => x.row), from: range.from, to: range.to, granularity: f.granularity,
      stages: entities.stages, sources: entities.sourceMap, people: entities.people,
    });
    const top = new Set((s.kind === "source" ? report.sources : report.people).series.map((x) => x.key).filter((k) => k !== OTHER_KEY && k !== NONE_KEY));
    picked = inBucket.filter(({ row }) => {
      if (row.phase === "LOST") return false;
      const k = keyOf(row);
      if (s.key === NONE_KEY) return !k;
      if (s.key === OTHER_KEY) return !!k && !top.has(k);
      return k === s.key;
    });
  }
  return picked
    .map(({ deal: d, row }) => ({
      id: d.id,
      key: d.taskNumber && d.space ? `${d.space.key}-${d.taskNumber}` : null,
      title: d.title,
      customer: d.customer?.name ?? null,
      source: d.leadSource?.name ?? null,
      leadBy: d.leadBy?.name ?? null,
      stage: d.stage?.name ?? null,
      stageColor: d.stage?.color ?? null,
      phase: row.phase,
      profit: row.profit,
      leadDate: row.leadDate,
    }))
    .sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0))
    .slice(0, 500);
}
