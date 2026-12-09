"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireCommerceManage } from "@/lib/commerce/commerce-access";
import { ct } from "@/lib/commerce/commerce-i18n";
import { readableProjectIds } from "@/lib/projects/project-access";
import { CSV_MAX_CHARS, parseAdsCsv, type AdsCsvError } from "@/lib/commerce/ads-csv";
import {
  CAMPAIGN_LOG_FIELDS,
  METRIC_LOG_FIELDS,
  adsCampaignSchema,
  adsMetricSchema,
  commerceIdSchema,
  diffFields,
  parseCommerceInput,
  ymdOf,
  type AdsCampaignInput,
  type FieldChange,
  type LogValue,
} from "@/lib/commerce/ads-model";
import type { ChangeAction, ChangeEntityType, MetricSource } from "@/lib/commerce/commerce-catalog";

// Media Ads (OGS-81 spec 04.4). Chỉ commerce.manage (commerce-access.ts — chặn luôn agent / MCP; os-actions-model.ts chặn module
// commerce-*). Mọi lần tạo / sửa chiến dịch và nhập số liệu (tay / CSV) ghi CommerceChangeLog trong CÙNG giao dịch: người đổi, trường,
// giá trị cũ → mới. Không đụng gì tới nền tảng quảng cáo (không đổi ngân sách thật).

type Tx = Prisma.TransactionClient;

function revalidate(campaignId?: string) {
  revalidatePath("/commerce");
  if (campaignId) revalidatePath(`/commerce/ads/${campaignId}`);
}

function logData(
  entityType: ChangeEntityType,
  entityId: string,
  userId: string,
  action: ChangeAction,
  changes: readonly FieldChange[],
): Prisma.CommerceChangeLogCreateManyInput[] {
  return changes.map((c) => ({ entityType, entityId, userId, action, field: c.field, oldValue: c.oldValue, newValue: c.newValue }));
}

// ---------- Chiến dịch ----------

/** Khách – dự án – người hợp lệ. Dự án chỉ kiểm "xem được" khi chọn mới / đổi (sửa ngân sách chiến dịch cũ không bị chặn). */
async function assertCampaignRefs(
  session: Awaited<ReturnType<typeof requireCommerceManage>>["session"],
  data: AdsCampaignInput,
  before: { customerId: string | null; projectId: string | null; picUserId: string | null; changeApproverId: string | null } | null,
): Promise<void> {
  const refChanged = !before || before.customerId !== data.customerId || before.projectId !== data.projectId;
  if (refChanged) {
    const link = await db.crmCustomerProject.findUnique({
      where: { customerId_projectId: { customerId: data.customerId, projectId: data.projectId } },
      select: { customerId: true },
    });
    if (!link) throw new ActionError(ct("msg.customerProjectMismatch"));
    if (!(await readableProjectIds(session, [data.projectId])).has(data.projectId)) throw new ActionError(ct("msg.projectNotReadable"));
  }
  const people = [
    ...(!before || before.picUserId !== data.picUserId ? [data.picUserId] : []),
    ...(data.changeApproverId && (!before || before.changeApproverId !== data.changeApproverId) ? [data.changeApproverId] : []),
  ];
  if (people.length) {
    const active = await db.user.count({ where: { id: { in: people }, locked: false } });
    if (active !== new Set(people).size) throw new ActionError(ct("msg.userNotFound"));
  }
}

type CampaignRecord = Record<(typeof CAMPAIGN_LOG_FIELDS)[number], LogValue>;

function campaignRecord(v: {
  name: string;
  customerId: string | null;
  projectId: string | null;
  picUserId: string | null;
  objective: string;
  approvedBudgetVnd: number | Prisma.Decimal;
  startDate: Date;
  endDate: Date;
  brief: string | null;
  skuText: string | null;
  cpaThresholdVnd: number | Prisma.Decimal | null;
  roasThreshold: number | Prisma.Decimal | null;
  changeApproverId: string | null;
  archived: boolean;
}): CampaignRecord {
  return {
    name: v.name,
    customerId: v.customerId,
    projectId: v.projectId,
    picUserId: v.picUserId,
    objective: v.objective,
    approvedBudgetVnd: Number(v.approvedBudgetVnd),
    startDate: ymdOf(v.startDate),
    endDate: ymdOf(v.endDate),
    brief: v.brief,
    skuText: v.skuText,
    cpaThresholdVnd: v.cpaThresholdVnd === null ? null : Number(v.cpaThresholdVnd),
    roasThreshold: v.roasThreshold === null ? null : Number(v.roasThreshold),
    changeApproverId: v.changeApproverId,
    archived: v.archived,
  };
}

const REF_FIELDS = new Set(["customerId", "projectId", "picUserId", "changeApproverId"]);

/** Log lưu TÊN thay cho mã của khách / dự án / người (dễ đọc, không cần tra lại). */
async function labelRefChanges(tx: Tx, changes: FieldChange[]): Promise<FieldChange[]> {
  const ids = (field: string) => changes.filter((c) => c.field === field).flatMap((c) => [c.oldValue, c.newValue]).filter((v): v is string => !!v);
  const [customers, projects, users] = await Promise.all([
    tx.crmCustomer.findMany({ where: { id: { in: ids("customerId") } }, select: { id: true, name: true } }),
    tx.spaceProject.findMany({ where: { id: { in: ids("projectId") } }, select: { id: true, name: true, projectCode: true } }),
    tx.user.findMany({ where: { id: { in: [...ids("picUserId"), ...ids("changeApproverId")] } }, select: { id: true, name: true } }),
  ]);
  const names = new Map<string, string>([
    ...customers.map((c) => [c.id, c.name] as const),
    ...projects.map((p) => [p.id, p.projectCode ? `${p.projectCode} · ${p.name}` : p.name] as const),
    ...users.map((u) => [u.id, u.name] as const),
  ]);
  const name = (id: string | null) => (id === null ? null : (names.get(id) ?? id));
  return changes.map((c) => (REF_FIELDS.has(c.field) ? { ...c, oldValue: name(c.oldValue), newValue: name(c.newValue) } : c));
}

export async function createAdsCampaign(input: unknown): Promise<{ id: string }> {
  const { session } = await requireCommerceManage();
  const data = parseCommerceInput(adsCampaignSchema, input);
  await assertCampaignRefs(session, data, null);
  const userId = session.user.id;
  const id = await db.$transaction(async (tx) => {
    const created = await tx.commerceAdsCampaign.create({ data: { ...data, createdById: userId }, select: { id: true } });
    const all = diffFields(null, campaignRecord(data), CAMPAIGN_LOG_FIELDS).filter((c) => !(c.field === "archived" && c.newValue === "false"));
    const changes = await labelRefChanges(tx, all);
    await tx.commerceChangeLog.createMany({ data: logData("ADS_CAMPAIGN", created.id, userId, "CREATE", changes) });
    return created.id;
  });
  revalidate(id);
  return { id };
}

export async function updateAdsCampaign(id: unknown, input: unknown): Promise<{ changed: number }> {
  const { session } = await requireCommerceManage();
  const campaignId = parseCommerceInput(commerceIdSchema, id);
  const data = parseCommerceInput(adsCampaignSchema, input);
  const before = await db.commerceAdsCampaign.findUnique({ where: { id: campaignId } });
  if (!before) throw new ActionError(ct("msg.campaignNotFound"));
  await assertCampaignRefs(session, data, before);
  const userId = session.user.id;
  const changed = await db.$transaction(async (tx) => {
    // Đọc lại trong giao dịch (khoá dòng) để log đúng giá trị cũ khi 2 người sửa cùng lúc.
    await tx.$queryRaw`SELECT id FROM commerce_ads_campaign WHERE id = ${campaignId} FOR UPDATE`;
    const current = await tx.commerceAdsCampaign.findUnique({ where: { id: campaignId } });
    if (!current) throw new ActionError(ct("msg.campaignNotFound"));
    const raw = diffFields(campaignRecord(current), campaignRecord(data), CAMPAIGN_LOG_FIELDS);
    if (raw.length === 0) return 0;
    await tx.commerceAdsCampaign.update({ where: { id: campaignId }, data });
    const changes = await labelRefChanges(tx, raw);
    await tx.commerceChangeLog.createMany({ data: logData("ADS_CAMPAIGN", campaignId, userId, "UPDATE", changes) });
    return changes.length;
  });
  revalidate(campaignId);
  return { changed };
}

// ---------- Số liệu theo ngày ----------

interface MetricValues {
  spendVnd: number;
  attributedRevenueVnd: number;
  ordersSuccess: number;
  ordersNetAfterReturn: number | null;
}

type MetricRecord = Record<(typeof METRIC_LOG_FIELDS)[number], LogValue>;

function metricRecord(m: { spendVnd: number | Prisma.Decimal; attributedRevenueVnd: number | Prisma.Decimal; ordersSuccess: number; ordersNetAfterReturn: number | null }): MetricRecord {
  return {
    spendVnd: Number(m.spendVnd),
    attributedRevenueVnd: Number(m.attributedRevenueVnd),
    ordersSuccess: m.ordersSuccess,
    ordersNetAfterReturn: m.ordersNetAfterReturn,
  };
}

/**
 * Ghi 1 ngày số liệu (tạo hoặc ghi đè) + log từng trường đổi. Nhập tay: action CREATE / UPDATE; CSV: IMPORT.
 * Trả "created" | "updated" | "same" (không đổi gì — không ghi log).
 */
async function writeMetric(tx: Tx, campaignId: string, date: Date, values: MetricValues, source: MetricSource, userId: string): Promise<"created" | "updated" | "same"> {
  const existing = await tx.commerceAdsMetric.findUnique({ where: { campaignId_date: { campaignId, date } } });
  const changes = diffFields(existing ? metricRecord(existing) : null, metricRecord(values), METRIC_LOG_FIELDS);
  if (existing && changes.length === 0) return "same";
  const metric = existing
    ? await tx.commerceAdsMetric.update({ where: { id: existing.id }, data: { ...values, source, updatedById: userId }, select: { id: true } })
    : await tx.commerceAdsMetric.create({ data: { campaignId, date, ...values, source, updatedById: userId }, select: { id: true } });
  const action: ChangeAction = source === "CSV" ? "IMPORT" : existing ? "UPDATE" : "CREATE";
  if (changes.length) await tx.commerceChangeLog.createMany({ data: logData("ADS_METRIC", metric.id, userId, action, changes) });
  return existing ? "updated" : "created";
}

async function assertCampaignExists(tx: Tx, campaignId: string) {
  // Khoá dòng chiến dịch: 2 lần nhập cùng ngày chạy nối tiếp, log cũ → mới không lệch.
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM commerce_ads_campaign WHERE id = ${campaignId} FOR UPDATE`;
  if (rows.length === 0) throw new ActionError(ct("msg.campaignNotFound"));
}

export async function saveAdsMetric(campaignId: unknown, input: unknown): Promise<{ result: "created" | "updated" | "same" }> {
  const { session } = await requireCommerceManage();
  const id = parseCommerceInput(commerceIdSchema, campaignId);
  const { date, ...values } = parseCommerceInput(adsMetricSchema, input);
  const result = await db.$transaction(async (tx) => {
    await assertCampaignExists(tx, id);
    return writeMetric(tx, id, date, values, "MANUAL", session.user.id);
  });
  revalidate(id);
  return { result };
}

export type ImportAdsCsvResult = { ok: true; count: number; created: number; updated: number } | { ok: false; errors: AdsCsvError[] };

/**
 * Nhập file CSV (nội dung chữ — trình duyệt đọc file rồi gửi lên). Có dòng sai → trả lỗi theo số dòng, KHÔNG nhập dòng nào.
 * Hợp lệ → mọi dòng ghi trong 1 giao dịch (lỗi giữa chừng = không còn dòng nào), ngày đã có bị ghi đè kèm log cũ → mới.
 */
export async function importAdsCsv(campaignId: unknown, csvText: unknown): Promise<ImportAdsCsvResult> {
  const { session } = await requireCommerceManage();
  const id = parseCommerceInput(commerceIdSchema, campaignId);
  if (typeof csvText !== "string") throw new ActionError(ct("csv.empty"));
  if (csvText.length > CSV_MAX_CHARS) return { ok: false, errors: [{ line: 0, message: ct("csv.tooBig", { max: 1000 }) }] };
  const parsed = parseAdsCsv(csvText);
  if (!parsed.ok) return { ok: false, errors: parsed.errors.slice(0, 50) };
  const userId = session.user.id;
  const counts = await db.$transaction(
    async (tx) => {
      await assertCampaignExists(tx, id);
      let created = 0;
      let updated = 0;
      for (const row of parsed.rows) {
        const values = { spendVnd: row.spendVnd, attributedRevenueVnd: row.attributedRevenueVnd, ordersSuccess: row.ordersSuccess, ordersNetAfterReturn: row.ordersNetAfterReturn };
        const r = await writeMetric(tx, id, row.date, values, "CSV", userId);
        if (r === "created") created++;
        else if (r === "updated") updated++;
      }
      await tx.commerceChangeLog.create({
        data: { entityType: "ADS_CAMPAIGN", entityId: id, userId, action: "IMPORT", field: "csv", oldValue: null, newValue: ct("log.importSummary", { count: parsed.rows.length }) },
      });
      return { created, updated };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
  revalidate(id);
  return { ok: true, count: parsed.rows.length, ...counts };
}
