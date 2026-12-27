"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess } from "@/lib/authz";
import { customerViewWhere, newCustomerTeamId, type WorkViewScope } from "@/lib/tasks/work-view-model";
import { parseInput } from "@/lib/validations/goal";
import { nextCustomerCode } from "@/lib/crm/codes";
import { nameKeyChanged, normalizeCustomerName } from "@/lib/crm/customer-name";
import { findCustomerNameConflict, lockCustomerNames } from "@/lib/crm/customer-name-db";
import { defaultProfileStatusFor } from "@/lib/crm/customer-catalogs-db";
import { getCustomerListMetrics } from "@/actions/crm-customer-metrics";
import { loadCustomerPolicy, type SpaceCustomerPolicy } from "@/lib/crm/customer-access";
import { humanUserWhere } from "@/lib/system-users";
import { loadCustomerMoneyTotals, viewerCanSeeMoney } from "@/lib/crm/customer-money";
import { CUSTOMER_REASSIGN_DENIED, customerDeniedMessage, defaultCustomerOwner, isOwnerChange } from "@/lib/crm/customer-permissions";
import { CLIENT_STATUSES, CLIENT_STATUS_LABELS } from "@/lib/crm/client-status-model";
import { loadClientListRows } from "@/lib/crm/clients-screen-server";
import type { ClientListRow } from "@/lib/crm/clients-screen-model";
import { exportColumnCatalog, needsListStats, pickExportColumns, type ExportColumnOption } from "@/lib/crm/customer-export-model";
import {
  duplicateRowName,
  EXPORT_MAX_ROWS,
  type ExportMoneyColumn,
  exportMoneyColumns,
  guardExistingRows,
  IMPORT_CELL_MAX,
  IMPORT_MAX_COLS,
  IMPORT_MAX_ROWS,
  importStatus,
  normalizePhone,
  parseCustomerImport,
  type ImportContext,
  type ImportMatch,
  type ImportRow,
  type ImportStatus,
} from "@/lib/crm/customer-excel";

// Import / Export Excel khách hàng (docs/specs/CRM-lead-dashboard.md 6.8). File đọc / ghi ở client (thư viện xlsx);
// server nhận bảng chuỗi, kiểm lại TOÀN BỘ (không tin preview của client) rồi mới ghi.
// Quyền (vai trò trong space): import = "customer.create"; chọn "Cập nhật dòng trùng" cần quyền sửa khách
// ("customer.edit_own" — có sẵn khi có "customer.edit") và từng dòng trùng theo luật "của mình / của người khác"
// (src/lib/crm/customer-permissions.ts): khách của người khác cần "customer.edit", đổi người phụ trách cần
// "customer.edit" — không được thì dòng đó là dòng lỗi (xem trước đã báo). Dòng tạo mới không ghi người phụ trách mà
// người import không có "customer.edit" → người import phụ trách. Export = "customer.export" (mặc định Owner / Quản
// lý). Số deal mở chỉ đếm deal người xuất thấy (security level). Danh mục cho file mẫu (nguồn, thành viên, trường)
// chỉ trả cho người import được.

const tableSchema = z
  .array(z.array(z.string().max(IMPORT_CELL_MAX, "Ô quá dài")).max(IMPORT_MAX_COLS, "File quá nhiều cột"))
  .min(1, "File trống")
  .max(IMPORT_MAX_ROWS + 1, `Tối đa ${IMPORT_MAX_ROWS} dòng mỗi lần`);
const modeSchema = z.enum(["skip", "update"]);
const BATCH = 500;

export interface CustomerExcelMeta {
  canImport: boolean;
  canUpdate: boolean;
  canExport: boolean;
  /** Danh mục cho file mẫu (sheet "Danh mục"). */
  sources: string[];
  members: { name: string; username: string }[];
  customFields: { name: string; type: string; options: string[]; required: boolean }[];
}

/**
 * Danh mục + khách có sẵn để ghép dòng. OGS-174: chỉ khách người import mở được (customerViewWhere — Manager / Staff khách team mình) — dòng
 * trùng khách ngoài phạm vi không được ghép để cập nhật.
 */
async function loadContext(spaceId: string, scope: WorkViewScope): Promise<ImportContext> {
  const [sources, members, customFields, existing] = await Promise.all([
    db.crmLeadSource.findMany({ where: { spaceId }, select: { id: true, name: true, active: true } }),
    db.spaceMember.findMany({ where: { spaceId }, select: { user: { select: { id: true, username: true, name: true } } } }),
    db.customField.findMany({
      where: { spaceId, entity: "customer" },
      select: { id: true, name: true, type: true, options: true, required: true },
      orderBy: { sortOrder: "asc" },
    }),
    db.crmCustomer.findMany({
      where: { AND: [{ spaceId }, customerViewWhere(scope)] },
      select: { id: true, code: true, name: true, phone: true, email: true, ownerId: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return {
    sources,
    members: members.map((m) => m.user),
    customFields,
    existing,
  };
}

async function requireCrmSpace(spaceId: string): Promise<{ spaceId: string; userId: string }> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "read");
  const space = await db.space.findUnique({ where: { id: sid }, select: { type: true } });
  if (space?.type !== "CRM") throw new ActionError("Chỉ space CRM mới có khách hàng");
  return { spaceId: sid, userId: session.user.id };
}

export async function getCustomerExcelMeta(spaceId: string): Promise<CustomerExcelMeta> {
  const session = await requireAuth();
  const { spaceId: sid } = await requireCrmSpace(spaceId);
  // OGS-174: cờ theo cùng lớp kiểm quyền với máy chủ (Finance chỉ đọc → không nhập / cập nhật được).
  const policy = await loadCustomerPolicy(session, sid);
  const has = policy?.has ?? (() => false);
  const [canImport, canUpdate, canExport] = [has("customer.create"), has("customer.edit_own"), has("customer.export")];
  if (!canImport) return { canImport, canUpdate, canExport, sources: [], members: [], customFields: [] };
  const [sources, members, fields] = await Promise.all([
    db.crmLeadSource.findMany({ where: { spaceId: sid, active: true }, select: { name: true }, orderBy: { order: "asc" } }),
    // Danh mục "Người phụ trách" trong file mẫu: không gồm tài khoản hệ thống (admin). Ghép khi import (loadContext) vẫn
    // nhận đủ thành viên — file xuất ra có khách của admin nhập lại không bị đổi chủ sang người "gần đúng".
    db.spaceMember.findMany({ where: { spaceId: sid, user: humanUserWhere() }, select: { user: { select: { name: true, username: true } } }, orderBy: { user: { name: "asc" } } }),
    db.customField.findMany({ where: { spaceId: sid, entity: "customer" }, select: { name: true, type: true, options: true, required: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  return {
    canImport,
    canUpdate,
    canExport,
    sources: sources.map((s) => s.name),
    members: members.map((m) => m.user),
    customFields: fields.map((f) => {
      let options: string[] = [];
      try { const p: unknown = f.options ? JSON.parse(f.options) : []; if (Array.isArray(p)) options = p.map(String); } catch { /* bỏ */ }
      return { name: f.name, type: f.type, options, required: f.required };
    }),
  };
}

// ========== Import ==========

export interface ImportPreviewRow {
  rowNumber: number;
  name: string | null;
  phone: string | null;
  email: string | null;
  errors: string[];
  match: ImportMatch;
}

export interface ImportPreview {
  fileError: string | null;
  ignoredHeaders: string[];
  rows: ImportPreviewRow[];
}

const previewRow = (r: ImportRow): ImportPreviewRow => ({
  rowNumber: r.rowNumber,
  name: r.data.name ?? null,
  phone: r.data.phone ?? null,
  email: r.data.email ?? null,
  errors: r.errors,
  match: r.match,
});

/** Bước 1: kiểm file, KHÔNG ghi gì. */
export async function previewCustomerImport(spaceId: string, table: string[][]): Promise<ImportPreview> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "customer.create");
  await requireCrmSpace(sid);
  const rows = parseInput(tableSchema, table);
  const [ctx, policy] = await Promise.all([loadContext(sid, session.user.workScope), loadCustomerPolicy(session, sid)]);
  const parsed = parseCustomerImport(rows, ctx);
  const guarded = guardExistingRows(parsed.rows, updateGuard(ctx, policy));
  return { fileError: parsed.fileError, ignoredHeaders: parsed.ignoredHeaders, rows: guarded.map(previewRow) };
}

/**
 * Lý do người import không được CẬP NHẬT 1 khách có sẵn (null = được): khách của người khác mà không có
 * "customer.edit"; ô Người phụ trách (có giá trị) khác người phụ trách hiện tại mà không có "customer.edit".
 */
function updateGuard(ctx: ImportContext, policy: SpaceCustomerPolicy | null) {
  const ownerOf = new Map(ctx.existing.map((c) => [c.id, c.ownerId ?? null]));
  return (customerId: string, row: ImportRow): string | null => {
    if (!policy) return customerDeniedMessage(() => false, "edit");
    const owner = ownerOf.get(customerId) ?? null;
    const can = policy.can(owner);
    if (!can.edit) return customerDeniedMessage(policy.has, "edit");
    if (isOwnerChange(owner, row.data.ownerId || undefined) && !can.reassign) return CUSTOMER_REASSIGN_DENIED;
    return null;
  };
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  /** Mọi dòng không tạo / cập nhật được (để tải file lỗi). */
  problems: { rowNumber: number; status: ImportStatus; message: string }[];
}

/**
 * Bước 2: kiểm lại từ đầu rồi ghi theo lô 500 dòng / transaction. Dòng lỗi không chặn dòng hợp lệ.
 * OGS-57: khách mới nhận mã CUS (bộ đếm dùng chung với form); tên trùng khách đã có / dòng trước → bỏ qua dòng, báo lỗi
 * (kiểm lại trong transaction, khoá theo space — người khác vừa tạo cùng tên cũng bị bắt).
 */
export async function commitCustomerImport(spaceId: string, table: string[][], mode: "skip" | "update"): Promise<ImportResult> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "customer.create");
  await requireCrmSpace(sid);
  const m = parseInput(modeSchema, mode);
  if (m === "update") await assertSpaceAccess(session, sid, "customer.edit_own");
  const [ctx, policy] = await Promise.all([loadContext(sid, session.user.workScope), loadCustomerPolicy(session, sid)]);
  const parsed = parseCustomerImport(parseInput(tableSchema, table), ctx);
  if (parsed.fileError) throw new ActionError(parsed.fileError);
  // Dòng trùng khách của người khác / đổi người phụ trách mà không có "customer.edit" → dòng lỗi (không ghi).
  const rows = guardExistingRows(parsed.rows, updateGuard(ctx, policy));

  const result: ImportResult = { created: 0, updated: 0, skipped: 0, failed: 0, problems: [] };
  const todo: { row: ImportRow; status: "create" | "update" }[] = [];
  for (const row of rows) {
    const { status, message } = importStatus(row, m);
    if (status === "create" || status === "update") todo.push({ row, status });
    else {
      if (status === "skip") result.skipped++;
      else result.failed++;
      result.problems.push({ rowNumber: row.rowNumber, status, message: message ?? "" });
    }
  }

  const userId = session.user.id;
  // OGS-174: khách mới gắn team V6.3 của người nhập (User.team_id; không có team → chưa gắn).
  const teamId = newCustomerTeamId(session.user.workScope);
  // Khách mới từ file nhận Trạng thái hồ sơ mặc định (Pitching — OGS-57).
  const profileStatusId = todo.some((t) => t.status === "create") ? await defaultProfileStatusFor(sid) : null;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    await db.$transaction(
      async (tx) => {
        await lockCustomerNames(tx, sid);
        for (const { row, status } of batch) {
          const d = row.data;
          const fields = { name: d.name, phone: d.phone, email: d.email, company: d.company, address: d.address, province: d.province, tags: d.tags, notes: d.notes, leadSourceId: d.leadSourceId, ownerId: d.ownerId };
          // Ô trống không ghi đè (undefined = giữ nguyên).
          const provided = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== "")) as Record<string, string>;
          let customerId: string;
          if (status === "create") {
            // Khách vừa được tạo chen giữa preview và commit cùng SĐT → báo trùng thay vì tạo bản thứ 2.
            // Chỉ xét SĐT đọc được (9–11 chữ số) — SĐT lạ không dùng để nhận diện trùng.
            if (d.phone && normalizePhone(d.phone) && (await tx.crmCustomer.findFirst({ where: { spaceId: sid, phone: d.phone }, select: { id: true } }))) {
              result.skipped++;
              result.problems.push({ rowNumber: row.rowNumber, status: "skip", message: "Bỏ qua — SĐT vừa được thêm bởi người khác" });
              continue;
            }
            // Trùng tên khách đã có (kể cả khách vừa tạo ở dòng trước / người khác vừa thêm) → bỏ qua dòng.
            const dup = await findCustomerNameConflict(tx, sid, d.name!);
            if (dup) {
              result.failed++;
              result.problems.push({ rowNumber: row.rowNumber, status: "error", message: duplicateRowName(dup) });
              continue;
            }
            // Không ghi người phụ trách mà người import không có "customer.edit" → người import phụ trách.
            const ownerId = defaultCustomerOwner(policy?.has ?? (() => false), userId, provided.ownerId);
            const created = await tx.crmCustomer.create({
              data: { spaceId: sid, code: await nextCustomerCode(tx, sid), name: d.name!, normalizedName: normalizeCustomerName(d.name!), profileStatusId, ...provided, ownerId, teamId, createdById: userId },
              select: { id: true, name: true },
            });
            customerId = created.id;
            await tx.customerChangeLog.create({ data: { customerId, field: "created", newValue: `${created.name.slice(0, 900)} (import Excel)`, userId } });
            result.created++;
          } else {
            customerId = (row.match as { customerId: string }).customerId;
            const before = await tx.crmCustomer.findUnique({ where: { id: customerId } });
            if (!before) continue;
            // Đổi tên thành tên của khách khác → không cập nhật dòng này.
            if (provided.name && nameKeyChanged(before.name, provided.name)) {
              const dup = await findCustomerNameConflict(tx, sid, provided.name, customerId);
              if (dup) {
                result.failed++;
                result.problems.push({ rowNumber: row.rowNumber, status: "error", message: `Không đổi tên được — ${duplicateRowName(dup)}` });
                continue;
              }
            }
            const changed = Object.keys(provided).filter((k) => String((before as Record<string, unknown>)[k] ?? "") !== provided[k]);
            if (changed.length > 0) {
              const data: Record<string, string> = Object.fromEntries(changed.map((k) => [k, provided[k]]));
              if (data.name !== undefined) data.normalizedName = normalizeCustomerName(data.name);
              await tx.crmCustomer.update({ where: { id: customerId }, data });
              await tx.customerChangeLog.createMany({
                data: changed.map((field) => ({
                  customerId,
                  field,
                  oldValue: (before as Record<string, unknown>)[field] == null ? null : String((before as Record<string, unknown>)[field]).slice(0, 1000),
                  newValue: provided[field].slice(0, 1000),
                  userId,
                })),
              });
            }
            result.updated++;
          }
          for (const [customFieldId, value] of Object.entries(d.custom)) {
            const key = { customFieldId_customerId: { customFieldId, customerId } };
            const before = await tx.customFieldValue.findUnique({ where: key, select: { value: true } });
            if (before?.value === value) continue;
            await tx.customFieldValue.upsert({ where: key, update: { value }, create: { customFieldId, customerId, value } });
            if (status === "update") {
              await tx.customerChangeLog.create({
                data: { customerId, field: `cf:${customFieldId}`, oldValue: before?.value?.slice(0, 1000) ?? null, newValue: value.slice(0, 1000), userId },
              });
            }
          }
        }
      },
      { timeout: 60_000 },
    );
  }
  result.problems.sort((a, b) => a.rowNumber - b.rowNumber);
  revalidatePath(`/spaces/${sid}`, "layout");
  return result;
}

// ========== Export ==========

export interface CustomerExport {
  headers: string[];
  rows: (string | number)[][];
  truncated: boolean;
}

/** Cột người xuất chọn được trong hộp Xuất Excel (OGS-299) — cột tiền theo quyền như file xuất. */
async function loadExportCatalog(sid: string, userId: string) {
  const [fields, canSeeMoney] = await Promise.all([
    db.customField.findMany({ where: { spaceId: sid, entity: "customer" }, select: { id: true, name: true, type: true }, orderBy: { sortOrder: "asc" } }),
    viewerCanSeeMoney(userId),
  ]);
  const moneyColumns = exportMoneyColumns(canSeeMoney);
  return { fields, canSeeMoney, moneyColumns, catalog: exportColumnCatalog({ customFields: fields, moneyColumns }) };
}

/** Danh mục cột cho hộp Xuất Excel của tab Khách hàng > Danh sách (OGS-299). */
export async function getCustomerExportColumns(spaceId: string): Promise<ExportColumnOption[]> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "customer.export");
  await requireCrmSpace(sid);
  return (await loadExportCatalog(sid, session.user.id)).catalog;
}

const exportOptionsSchema = z
  .object({
    columns: z.array(z.string().min(1).max(60)).max(300).optional(),
    statuses: z.array(z.enum(CLIENT_STATUSES)).max(CLIENT_STATUSES.length).optional(),
  })
  .optional();

/**
 * Dữ liệu file xuất — `customerIds` = các khách đang hiện theo bộ lọc / ô Tìm (null = tất cả).
 * OGS-299: `options.columns` = khoá cột đã tick trong hộp Xuất Excel (thiếu = bố cục file cũ); `options.statuses` = trạng thái khách đã tick
 * (thiếu = mọi trạng thái).
 */
export async function exportCustomers(
  spaceId: string,
  customerIds: string[] | null,
  options?: { columns?: string[]; statuses?: string[] },
): Promise<CustomerExport> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "customer.export");
  await requireCrmSpace(sid);
  const ids = customerIds === null ? null : parseInput(z.array(z.string().min(1).max(40)).max(EXPORT_MAX_ROWS + 1), customerIds);
  const opts = parseInput(exportOptionsSchema, options);
  if (opts?.columns && opts.columns.length === 0) throw new ActionError("Chọn ít nhất 1 cột để xuất");
  if (opts?.statuses && opts.statuses.length === 0) throw new ActionError("Chọn ít nhất 1 trạng thái khách để xuất");

  const [customers, { fields, canSeeMoney, moneyColumns, catalog }, metrics] = await Promise.all([
    db.crmCustomer.findMany({
      // OGS-174: chỉ khách người xuất mở được (Manager / Staff: khách team mình hoặc mình phụ trách; People: không khách nào).
      where: {
        AND: [
          { spaceId: sid, ...(ids ? { id: { in: ids } } : {}), ...(opts?.statuses ? { status: { in: opts.statuses } } : {}) },
          customerViewWhere(session.user.workScope),
        ],
      },
      select: {
        id: true, code: true, name: true, status: true, phone: true, email: true, company: true, address: true, province: true, tags: true, notes: true, createdAt: true,
        leadSource: { select: { name: true } },
        owner: { select: { username: true } },
        customFieldValues: { select: { customFieldId: true, value: true } },
      },
      orderBy: { createdAt: "desc" },
      take: EXPORT_MAX_ROWS + 1,
    }),
    loadExportCatalog(sid, session.user.id),
    getCustomerListMetrics(sid),
  ]);
  const columns = pickExportColumns(catalog, opts?.columns ?? null);
  if (columns.length === 0) throw new ActionError("Chọn ít nhất 1 cột để xuất");
  const truncated = customers.length > EXPORT_MAX_ROWS;
  const shown = customers.slice(0, EXPORT_MAX_ROWS);
  // OGS-170: Giá trị HĐ luôn có; Đã thu / Còn phải thu / Ngân sách chỉ khi có quyền money.collected.view (không có quyền → không có cột).
  const money = moneyColumns.some((k) => columns.some((c) => c.key === k))
    ? await loadCustomerMoneyTotals(shown.map((c) => c.id), canSeeMoney)
    : new Map<string, unknown>();
  // OGS-299: Ngành / Số nhãn / Số dự án đang chạy — cùng cách đếm với bảng tab Danh sách (truy vấn gộp), chỉ khi có tick các cột này.
  const stats = needsListStats(columns)
    ? new Map((await loadClientListRows(session, shown.map((c) => ({ id: c.id, name: c.name, code: c.code, status: c.status, pic: null, firstBrandId: null })))).map((r) => [r.id, r]))
    : new Map<string, ClientListRow>();
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const fmtDate = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10).split("-").reverse().join("/");
  const cfCell = (type: string, v: string) => (type === "DATE" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split("-").reverse().join("/") : type === "CHECKBOX" ? (v === "true" ? "Có" : "Không") : v);
  const rows = shown.map((c) => {
    const m = metrics.byCustomer[c.id];
    const cash = money.get(c.id) as Partial<Record<(typeof moneyColumns)[number], number | null>> | undefined;
    const values = new Map(c.customFieldValues.map((v) => [v.customFieldId, v.value]));
    const st = stats.get(c.id);
    const cell = (key: string): string | number => {
      switch (key) {
        case "code": return c.code ?? "";
        case "name": return c.name;
        case "status": return CLIENT_STATUS_LABELS[c.status] ?? c.status;
        case "phone": return c.phone ?? "";
        case "email": return c.email ?? "";
        case "company": return c.company ?? "";
        case "address": return c.address ?? "";
        case "province": return c.province ?? "";
        case "source": return c.leadSource?.name ?? "";
        case "owner": return c.owner?.username ?? "";
        case "tags": return c.tags ?? "";
        case "notes": return c.notes ?? "";
        case "industry": return st?.industries.join(", ") ?? "";
        case "brands": return st?.brandCount ?? 0;
        case "projects": return st?.runningProjectCount ?? 0;
        case "createdAt": return fmtDate(c.createdAt);
        case "openDeals": return m?.openDeals ?? 0;
      }
      if (key.startsWith("cf:")) {
        const f = fieldById.get(key.slice(3));
        return f ? cfCell(f.type, values.get(f.id) ?? "") : "";
      }
      return cash?.[key as ExportMoneyColumn] ?? "";
    };
    return columns.map((col) => cell(col.key));
  });
  return { headers: columns.map((c) => c.header), rows, truncated };
}
