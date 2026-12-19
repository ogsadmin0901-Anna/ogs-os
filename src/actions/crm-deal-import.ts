"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { customerViewWhere, newCustomerTeamId } from "@/lib/tasks/work-view-model";
import { assertSpaceAccess, canAccessSpace, isOwnedBy } from "@/lib/authz";
import { securityLevelWhere, userHasPermission } from "@/lib/permissions";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { defaultCustomerOwner } from "@/lib/crm/customer-permissions";
import { parseInput } from "@/lib/validations/goal";
import { nextCustomerCode } from "@/lib/crm/codes";
import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { findCustomerNameConflict, lockCustomerNames } from "@/lib/crm/customer-name-db";
import { defaultProfileStatusFor } from "@/lib/crm/customer-catalogs-db";
import { duplicateRowName } from "@/lib/crm/customer-excel";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import { lossReasonError, LOSS_REASON_REQUIRED } from "@/lib/crm/deal-model";
import { nextDealCode } from "@/lib/crm/deal-server";
import { roundMoney } from "@/lib/sales/money";
import { vnDateFromYMD } from "@/lib/vn-time";
import { normalizeHeader, normalizePhone } from "@/lib/crm/customer-excel";
import { humanUserWhere } from "@/lib/system-users";
import {
  DEAL_IMPORT_MAX_ROWS,
  importMilestones,
  parseDealImport,
  suggestMatch,
  suggestProduct,
  suggestStage,
  type DealImportMapping,
  type DealImportRow,
} from "@/lib/crm/deal-import";

// Import deal từ file Sale Funnel (Jira CRM export) / file mẫu QMS vào Pipeline của space CRM.
// 2 bước: xem trước (kiểm dòng + gợi ý ghép giá trị) → ghi (kiểm lại toàn bộ, không tin client).
// Mã Jira (Khóa issue) lưu ở WorkItem.externalKey: import lại cùng file → cập nhật deal cũ (hoặc bỏ qua), không tạo trùng.
// Khách: khớp SĐT (chuẩn hoá) → tên khách (bỏ dấu) → tạo mới (mã CUS tự cấp — OGS-57). Khách sắp tạo mới mà trùng tên
// (chuẩn hoá) khách đã có / khách vừa tạo ở dòng trước → bỏ qua dòng, báo lỗi (không tạo khách trùng, không tạo deal).
// Quyền: "issue.create" + "customer.create"; cập nhật deal cũ (chế độ "Cập nhật theo file") cần thêm quyền sửa việc
// ("issue.edit_own" — có sẵn khi có "issue.edit") và TỪNG deal theo luật "của mình / của người khác" (2026-10-23): deal
// mình tạo / được giao / phụ trách, hoặc "issue.edit" cho deal của người khác — không được thì dòng lỗi, không ghi.
// Ghép theo mã chỉ với DEAL người import XEM ĐƯỢC (security level, không bypass ADMIN): mã trùng với deal bị ẩn hoặc với
// work item không phải Deal → dòng lỗi, không cập nhật / không tạo (externalKey unique theo space).
// Khách tạo mới từ file: không có người phụ trách mà người import không có "customer.edit" → người import phụ trách.

const tableSchema = z
  .array(z.array(z.string().max(20_000, "Ô quá dài")).max(80, "File quá nhiều cột"))
  .min(1, "File trống")
  .max(DEAL_IMPORT_MAX_ROWS + 1, `Tối đa ${DEAL_IMPORT_MAX_ROWS} dòng mỗi lần`);
const mapSchema = z.record(z.string().max(300), z.string().max(40));
const mappingSchema = z.object({ statuses: mapSchema, products: mapSchema, sources: mapSchema, owners: mapSchema });
const modeSchema = z.enum(["update", "skip"]);
const BATCH = 100;

export interface DealImportOptions {
  stages: { id: string; name: string; phase: string }[];
  /** Product line ghép với cột "Sản phẩm" của file (WorkItem.productId). */
  products: { id: string; name: string }[];
  sources: { id: string; name: string }[];
  members: { id: string; name: string; username: string; avatarUrl: string | null }[];
}

async function loadOptions(spaceId: string): Promise<DealImportOptions> {
  const [stages, products, sources, members] = await Promise.all([
    db.crmPipelineStage.findMany({ where: { spaceId }, select: { id: true, name: true, phase: true }, orderBy: { order: "asc" } }),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.crmLeadSource.findMany({ where: { spaceId, active: true }, select: { id: true, name: true }, orderBy: { order: "asc" } }),
    // Người thực hiện chọn được khi ghép cột — không gồm tài khoản hệ thống (admin).
    db.spaceMember.findMany({ where: { spaceId, user: humanUserWhere() }, select: { user: { select: { id: true, name: true, username: true, avatarUrl: true } } }, orderBy: { user: { name: "asc" } } }),
  ]);
  return { stages, products, sources, members: members.map((m) => m.user) };
}

async function requireImport(spaceId: string) {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "issue.create");
  const space = await db.space.findUnique({ where: { id: sid }, select: { type: true } });
  if (space?.type !== "CRM") throw new ActionError("Chỉ space CRM mới import deal");
  await assertSpaceAccess(session, sid, "customer.create");
  const dealType = await db.workItemType.findFirst({ where: { spaceId: sid, name: "Deal" }, select: { id: true } });
  if (!dealType) throw new ActionError('Space chưa có loại work item "Deal"');
  return { session, spaceId: sid, dealTypeId: dealType.id };
}

/** Câu báo cho mã trùng với mục người import không được ghi đè (deal bị ẩn / không phải Deal). */
const keyTakenMessage = (key: string) => `Mã ${key} đã dùng cho một mục khác trong space (không phải deal bạn xem được) — không cập nhật`;
/** Deal có sẵn của người khác mà người import chỉ có quyền sửa việc của mình. */
const othersDealMessage = (key: string) =>
  `Deal mã ${key} là của người khác (không do bạn tạo / được giao) — cần quyền “Sửa việc của người khác” để cập nhật`;

/**
 * Mã đã có trong space: `deals` = deal người import xem được (mã → id); `blocked` = mã của mục còn lại (deal bị security
 * level ẩn, work item không phải Deal) — dòng đó báo lỗi; `others` = deal xem được nhưng KHÔNG phải của người import
 * (không tạo / được giao / phụ trách) — chỉ cập nhật được khi có "issue.edit".
 */
async function existingKeys(
  spaceId: string,
  userId: string,
  keys: string[],
): Promise<{ deals: Map<string, string>; blocked: Set<string>; others: Set<string> }> {
  if (keys.length === 0) return { deals: new Map(), blocked: new Set(), others: new Set() };
  const [all, visible] = await Promise.all([
    db.workItem.findMany({ where: { spaceId, externalKey: { in: keys } }, select: { externalKey: true } }),
    db.workItem.findMany({
      where: { AND: [{ spaceId, externalKey: { in: keys }, workItemType: { name: "Deal" } }, securityLevelWhere(userId)] },
      select: { id: true, externalKey: true, reporterId: true, assigneeId: true, ownerId: true },
    }),
  ]);
  const deals = new Map(visible.map((w) => [w.externalKey as string, w.id]));
  const blocked = new Set(all.map((w) => w.externalKey as string).filter((k) => !deals.has(k)));
  const others = new Set(
    visible.filter((w) => !isOwnedBy(userId, w.reporterId, w.assigneeId, w.ownerId)).map((w) => w.externalKey as string),
  );
  return { deals, blocked, others };
}

// ========== Xem trước ==========

export interface DealImportPreviewRow {
  rowNumber: number;
  key: string | null;
  title: string;
  customer: string | null;
  status: string | null;
  revenue: number | null;
  gp: number | null;
  errors: string[];
  skip: string | null;
  /** Đã có deal cùng mã trong space. */
  exists: boolean;
  /** Deal có sẵn mà người import KHÔNG cập nhật được (của người khác, thiếu "issue.edit") — chế độ Cập nhật = dòng lỗi. */
  locked: boolean;
}

export interface DealImportPreview {
  fileError: string | null;
  ignoredHeaders: string[];
  rows: DealImportPreviewRow[];
  distinct: { statuses: string[]; products: string[]; sources: string[]; owners: string[] };
  /** Gợi ý ghép (giá trị → id, "" = chưa ghép được). */
  suggested: DealImportMapping;
  options: DealImportOptions;
  /** Được chọn "Cập nhật theo file" (quyền sửa việc — của mình hoặc của người khác; từng deal xem `locked`). */
  canUpdate: boolean;
}

export async function previewDealImport(spaceId: string, table: string[][]): Promise<DealImportPreview> {
  const { session, spaceId: sid } = await requireImport(spaceId);
  const parsed = parseDealImport(parseInput(tableSchema, table));
  const options = await loadOptions(sid);
  const keys = parsed.rows.map((r) => r.key).filter((k): k is string => !!k);
  const [existing, canEditOthers] = await Promise.all([
    existingKeys(sid, session.user.id, keys),
    canAccessSpace(session, sid, "issue.edit"),
  ]);
  const memberOpts = options.members.flatMap((m) => [{ id: m.id, name: m.name }, { id: m.id, name: m.username }]);
  const fromList = <T extends { id: string; name: string }>(values: string[], opts: T[], fn = suggestMatch<T>) =>
    Object.fromEntries(values.map((v) => [v, fn(v, opts)]));
  return {
    fileError: parsed.fileError,
    ignoredHeaders: parsed.ignoredHeaders,
    rows: parsed.rows.map((r) => ({
      rowNumber: r.rowNumber, key: r.key, title: r.title, customer: r.customer, status: r.status, revenue: r.revenue, gp: r.gp,
      errors: r.key && existing.blocked.has(r.key) ? [...r.errors, keyTakenMessage(r.key)] : r.errors,
      skip: r.skip,
      exists: !!r.key && existing.deals.has(r.key),
      locked: !!r.key && existing.deals.has(r.key) && existing.others.has(r.key) && !canEditOthers,
    })),
    distinct: parsed.distinct,
    suggested: {
      statuses: fromList(parsed.distinct.statuses, options.stages, suggestStage),
      products: fromList(parsed.distinct.products, options.products, suggestProduct),
      sources: fromList(parsed.distinct.sources, options.sources),
      owners: fromList(parsed.distinct.owners, memberOpts),
    },
    options,
    canUpdate: await userHasPermission(session.user.id, sid, "issue.edit_own"),
  };
}

// ========== Ghi ==========

export interface DealImportResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  customersCreated: number;
  problems: { rowNumber: number; message: string }[];
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

export async function commitDealImport(
  spaceId: string,
  table: string[][],
  mapping: DealImportMapping,
  mode: "update" | "skip",
): Promise<DealImportResult> {
  const { session, spaceId: sid, dealTypeId } = await requireImport(spaceId);
  const m = parseInput(modeSchema, mode);
  if (m === "update") await assertSpaceAccess(session, sid, "issue.edit_own");
  // Cập nhật deal của người khác cần "issue.edit"; không có → dòng đó lỗi (deal của mình vẫn cập nhật được).
  // Khách mới từ file không có người phụ trách: người import không có "customer.edit" → người import phụ trách.
  const [canEditOthers, customerPolicy] = await Promise.all([
    canAccessSpace(session, sid, "issue.edit"),
    loadCustomerPolicy(session, sid),
  ]);
  const map = parseInput(mappingSchema, mapping);
  const parsed = parseDealImport(parseInput(tableSchema, table));
  if (parsed.fileError) throw new ActionError(parsed.fileError);
  const options = await loadOptions(sid);

  // Ghép phải trỏ tới đúng dữ liệu của space (không tin id từ client).
  const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id));
  const valid = { stage: ids(options.stages), product: ids(options.products), source: ids(options.sources), member: ids(options.members) };
  const pick = (dict: Record<string, string>, v: string | null, ok: Set<string>) => (v && dict[v] && ok.has(dict[v]) ? dict[v] : null);
  const phaseOf = new Map(options.stages.map((s) => [s.id, s.phase as "LEAD" | "QUALIFIED" | "WON" | "LOST"]));
  // Deal Status theo stage (OGS-60) — vào Cancel (Lost) cần lý do mất; file không có cột lý do nên chỉ deal đã có lý do mới qua.
  const statusOf = new Map(options.stages.map((s) => [s.id, dealOutcome("TODO", s.name, s.phase)]));
  const firstStage = options.stages[0]?.id ?? null;

  const result: DealImportResult = { created: 0, updated: 0, skipped: 0, failed: 0, customersCreated: 0, problems: [] };
  const existing = await existingKeys(sid, session.user.id, parsed.rows.map((r) => r.key).filter((k): k is string => !!k));
  const todo: DealImportRow[] = [];
  for (const r of parsed.rows) {
    if (r.errors.length) { result.failed++; result.problems.push({ rowNumber: r.rowNumber, message: r.errors.join("; ") }); }
    else if (r.key && existing.blocked.has(r.key)) { result.failed++; result.problems.push({ rowNumber: r.rowNumber, message: keyTakenMessage(r.key) }); }
    else if (m === "update" && r.key && existing.others.has(r.key) && !canEditOthers) {
      result.failed++;
      result.problems.push({ rowNumber: r.rowNumber, message: othersDealMessage(r.key) });
    }
    else if (r.skip) { result.skipped++; result.problems.push({ rowNumber: r.rowNumber, message: r.skip }); }
    else todo.push(r);
  }

  // Khách có sẵn: theo SĐT chuẩn hoá, rồi theo tên (bỏ dấu).
  // OGS-174: chỉ ghép deal vào khách người import mở được (Manager / Staff: khách team mình hoặc mình phụ trách).
  const customers = await db.crmCustomer.findMany({
    where: { AND: [{ spaceId: sid }, customerViewWhere(session.user.workScope)] },
    select: { id: true, name: true, phone: true },
  });
  const byPhone = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const c of customers) {
    const p = c.phone ? normalizePhone(c.phone) : null;
    if (p && !byPhone.has(p)) byPhone.set(p, c.id);
    const n = normalizeHeader(c.name);
    if (n && !byName.has(n)) byName.set(n, c.id);
  }
  // Chỉ deal xem được (existingKeys) — mã bị chặn đã bị loại khỏi `todo` ở trên.
  const existingByKey = existing.deals;
  // Stage + lý do mất hiện tại của deal có sẵn (luật Lost, thời điểm đổi stage — OGS-60).
  const prevState = new Map(
    (await db.workItem.findMany({ where: { id: { in: [...existingByKey.values()] } }, select: { id: true, stageId: true, lossReason: true } }))
      .map((w) => [w.id, w]),
  );

  const userId = session.user.id;
  // Khách mới tạo từ file nhận Trạng thái hồ sơ mặc định (Pitching — OGS-57).
  const profileStatusId = todo.length > 0 ? await defaultProfileStatusFor(sid) : null;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    await db.$transaction(
      async (tx: Tx) => {
        // Số deal (SALES-123) tăng dần — cùng khoá với createWorkItem.
        await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`task-number:${sid}`}))`;
        // Kiểm trùng tên khách mới trong transaction (OGS-57) — cùng khoá với form Thêm khách / nhập Excel.
        await lockCustomerNames(tx, sid);
        const [maxItem, maxSub, maxOrder] = await Promise.all([
          tx.workItem.aggregate({ where: { spaceId: sid }, _max: { taskNumber: true } }),
          tx.subtask.aggregate({ where: { workItem: { spaceId: sid } }, _max: { taskNumber: true } }),
          tx.workItem.aggregate({ _max: { backlogOrder: true } }),
        ]);
        let taskNumber = Math.max(maxItem._max.taskNumber ?? 0, maxSub._max.taskNumber ?? 0);
        let backlogOrder = maxOrder._max.backlogOrder ?? 0;

        const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
        for (const raw of batch) {
          // Ngày nhận lead: Ngày bắt đầu → Deposit Date → Setup Date → hôm nay (file Jira không có ngày tạo).
          const r = { ...raw, leadDate: raw.leadDate ?? raw.depositDate ?? raw.setupDate ?? today };
          const stageId = pick(map.statuses, r.status, valid.stage) ?? (r.status ? null : firstStage);
          const ownerId = pick(map.owners, r.owner, valid.member);
          const productId = pick(map.products, r.product, valid.product);
          const leadSourceId = pick(map.sources, r.source, valid.source);
          const phase = stageId ? phaseOf.get(stageId) ?? null : null;
          const existingId = r.key ? existingByKey.get(r.key) : undefined;
          if (existingId && m === "skip") { result.skipped++; result.problems.push({ rowNumber: r.rowNumber, message: `Bỏ qua — đã có deal mã ${r.key}` }); continue; }
          const prev = existingId ? prevState.get(existingId) : undefined;
          if (lossReasonError(stageId ? statusOf.get(stageId) ?? "OPEN" : "OPEN", prev?.lossReason)) {
            result.failed++;
            result.problems.push({ rowNumber: r.rowNumber, message: `${LOSS_REASON_REQUIRED} — file không có lý do; nhập lý do trên Ogs OS rồi đổi stage` });
            continue;
          }

          // Khách hàng
          let customerId: string | null = null;
          const phoneKey = r.phone ? normalizePhone(r.phone) : null;
          const nameKey = r.customer ? normalizeHeader(r.customer) : "";
          customerId = (phoneKey && byPhone.get(phoneKey)) || (nameKey && byName.get(nameKey)) || null;
          if (!customerId && (r.customer || phoneKey)) {
            const name = (r.customer || r.title).slice(0, 200);
            const dup = await findCustomerNameConflict(tx, sid, name);
            if (dup) {
              result.failed++;
              result.problems.push({ rowNumber: r.rowNumber, message: duplicateRowName(dup) });
              continue;
            }
            const c = await tx.crmCustomer.create({
              data: {
                spaceId: sid, code: await nextCustomerCode(tx, sid), name, normalizedName: normalizeCustomerName(name), profileStatusId,
                phone: r.phone, address: r.address, leadSourceId,
                ownerId: defaultCustomerOwner(customerPolicy?.has ?? (() => false), userId, ownerId),
                createdById: userId,
                // OGS-174: khách mới gắn team = phòng ban chính của người import (Manager / Staff).
                teamId: newCustomerTeamId(session.user.workScope),
              },
              select: { id: true, name: true },
            });
            await tx.customerChangeLog.create({ data: { customerId: c.id, field: "created", newValue: `${c.name.slice(0, 900)} (import Sale Funnel)`, userId } });
            customerId = c.id;
            if (phoneKey) byPhone.set(phoneKey, c.id);
            if (nameKey) byName.set(nameKey, c.id);
            result.customersCreated++;
          }

          const fields = {
            title: r.title,
            description: r.description,
            dealValue: r.revenue == null ? null : roundMoney(r.revenue),
            profit: r.gp == null ? null : roundMoney(r.gp),
            probability: r.probability,
            stageId,
            status: phase === "WON" ? ("DONE" as const) : ("TODO" as const),
            customerId,
            productId,
            leadSourceId,
            leadById: ownerId,
            ownerId,
            assigneeId: ownerId,
            referrerName: r.referrer,
            leadDate: vnDateFromYMD(r.leadDate),
            ...importMilestones(phase, r),
          };
          const now = new Date();
          if (existingId) {
            await tx.workItem.update({ where: { id: existingId }, data: { ...fields, ...(prev && prev.stageId !== stageId ? { stageChangedAt: now } : {}) } });
            result.updated++;
          } else {
            const created = await tx.workItem.create({
              data: {
                ...fields, spaceId: sid, typeId: dealTypeId, taskNumber: ++taskNumber, backlogOrder: ++backlogOrder,
                reporterId: userId, intake: "ACCEPTED", currency: "VND", externalKey: r.key,
                dealCode: await nextDealCode(tx, sid), stageChangedAt: stageId ? now : null,
              },
              select: { id: true },
            });
            if (r.key) existingByKey.set(r.key, created.id);
            result.created++;
          }
        }
      },
      { timeout: 120_000 },
    );
  }
  result.problems.sort((a, b) => a.rowNumber - b.rowNumber);
  revalidatePath(`/spaces/${sid}`, "layout");
  return result;
}
