"use server";

// Hồ sơ vận hành Commerce Operations (OGS-80 — tab E-commerce, Social Commerce / DTC, Cross-border). Trang 04 là THƯ VIỆN QUY TRÌNH:
// tiến độ việc theo dõi ở Dự án & Công việc, ở đây không đọc / hiện tiến độ task.
// Quyền (spec mục 8): xem = commerce.view; tạo / sửa / lưu trữ = commerce.manage (requireCommerce* — chặn luôn agent / MCP).
// Khách / dự án chọn trong form phải là khách / dự án người lưu XEM được; không xem được / đã xoá → lỗi đúng ô, không lưu.
// OGS-292: dự án phải ĐÃ GẮN với khách (crm_customer_project) — kể cả khi sửa hồ sơ cũ; lệch → lỗi ở ô Dự án. Hồ sơ cũ đang lệch được
// đánh dấu `projectMismatch` khi hiển thị (không tự đổi dữ liệu).
// Kiểm dữ liệu theo loại: src/lib/commerce/commerce-ops-model.ts. Không xoá cứng — chỉ lưu trữ.

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId, listReadableSpaceIds } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { humanUserWhere } from "@/lib/system-users";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { requireCommerceManage, requireCommerceView } from "@/lib/commerce/commerce-access";
import { ct } from "@/lib/commerce/commerce-i18n";
import { COMMERCE_TAB_KEYS, TAB_TYPE, type CommerceOpsType, type CommerceTab } from "@/lib/commerce/commerce-catalog";
import { parseOpsInput, readDetails, type FieldErrors, type OpsFilter } from "@/lib/commerce/commerce-ops-model";
import type { OpsFormOptions, OpsListResult, OpsRecordRow, OpsSaveResult, Option } from "@/lib/commerce/commerce-ops-types";
import { buildCustomerProjectMap, isProjectMismatch, type CustomerProjectMap } from "@/lib/commerce/customer-project-model";

const LIST_LIMIT = 500;
const PICK_LIMIT = 2000;

const recordInclude = {
  customer: { select: { id: true, name: true, code: true } },
  project: { select: { id: true, name: true, projectCode: true, spaceId: true } },
  pic: { select: { id: true, name: true } },
} satisfies Prisma.CommerceOpsRecordInclude;

type RecordWithRefs = Prisma.CommerceOpsRecordGetPayload<{ include: typeof recordInclude }>;

function toRow(r: RecordWithRefs, links: CustomerProjectMap): OpsRecordRow {
  return {
    id: r.id,
    type: r.type,
    name: r.name,
    customer: r.customer,
    project: r.project ? { id: r.project.id, name: r.project.name, code: r.project.projectCode, spaceId: r.project.spaceId } : null,
    pic: r.pic,
    projectMismatch: isProjectMismatch(links, r.customerId, r.projectId),
    archived: r.archived,
    updatedAt: r.updatedAt.toISOString(),
    details: readDetails(r.type, r.details),
  } as OpsRecordRow;
}

/** Liên kết khách–dự án của các hồ sơ (chỉ các cặp đang có trong hồ sơ) → bảng tra cho cờ lệch. */
async function linksOfRecords(records: readonly { customerId: string | null; projectId: string | null }[]): Promise<CustomerProjectMap> {
  const pairs = records.flatMap((r) => (r.customerId && r.projectId ? [{ customerId: r.customerId, projectId: r.projectId }] : []));
  if (pairs.length === 0) return {};
  const links = await db.crmCustomerProject.findMany({ where: { OR: pairs }, select: { customerId: true, projectId: true } });
  return buildCustomerProjectMap(links);
}

const codeLabel = (code: string | null | undefined, name: string) => (code ? `${code} · ${name}` : name);
const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, "vi");

function assertTab(tab: unknown): CommerceTab {
  if (typeof tab !== "string" || !(COMMERCE_TAB_KEYS as readonly string[]).includes(tab)) throw new ActionError(ct("msg.notFound"));
  return tab as CommerceTab;
}

/** Danh sách hồ sơ của 1 tab theo bộ lọc khách / dự án / PIC; mặc định ẩn hồ sơ đã lưu trữ. */
export async function listCommerceOps(tab: CommerceTab, filter: OpsFilter): Promise<OpsListResult> {
  await requireCommerceView();
  const type = TAB_TYPE[assertTab(tab)];
  const scope: Prisma.CommerceOpsRecordWhereInput = { type, ...(filter.archived ? {} : { archived: false }) };
  const where: Prisma.CommerceOpsRecordWhereInput = {
    AND: [
      scope,
      isId(filter.customerId) ? { customerId: filter.customerId } : {},
      isId(filter.projectId) ? { projectId: filter.projectId } : {},
      isId(filter.picUserId) ? { picUserId: filter.picUserId } : {},
    ],
  };
  const [records, all] = await Promise.all([
    db.commerceOpsRecord.findMany({ where, include: recordInclude, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: LIST_LIMIT }),
    // Lựa chọn của ô lọc: khách / dự án / PIC có hồ sơ ở tab (không phụ thuộc lọc đang chọn).
    db.commerceOpsRecord.findMany({
      where: scope,
      select: {
        customer: { select: { id: true, name: true, code: true } },
        project: { select: { id: true, name: true, projectCode: true } },
        pic: { select: { id: true, name: true } },
      },
      take: PICK_LIMIT,
    }),
  ]);
  const customers = new Map<string, string>();
  const projects = new Map<string, string>();
  const pics = new Map<string, string>();
  for (const r of all) {
    if (r.customer) customers.set(r.customer.id, codeLabel(r.customer.code, r.customer.name));
    if (r.project) projects.set(r.project.id, codeLabel(r.project.projectCode, r.project.name));
    if (r.pic) pics.set(r.pic.id, r.pic.name);
  }
  const opts = (m: Map<string, string>) => [...m].map(([value, label]) => ({ value, label })).sort(byLabel);
  const links = await linksOfRecords(records);
  return {
    rows: records.map((r) => toRow(r, links)),
    totalUnfiltered: all.length,
    options: { customers: opts(customers), projects: opts(projects), pics: opts(pics) },
  };
}

/** Khách người dùng xem được (thành viên space CRM của khách / ADMIN). */
async function readableCustomerWhere(session: AuthSession): Promise<Prisma.CrmCustomerWhereInput> {
  const readable = await listReadableSpaceIds(session);
  // OGS-174: AND phạm vi mở hồ sơ khách (Manager / Staff: khách team mình hoặc mình phụ trách).
  return { AND: [{ space: { type: "CRM", ...(readable === "ALL" ? {} : { id: { in: readable } }) } }, customerViewWhere(session.user.workScope)] };
}

/**
 * Lựa chọn của form tạo / sửa. OGS-292 (thay quy tắc OGS-80 mục 12): kèm bảng dự án đã gắn của từng khách để ô Dự án chỉ liệt kê dự án của
 * khách đang chọn (chỉ dự án người dùng xem được).
 */
export async function getCommerceOpsFormOptions(): Promise<OpsFormOptions> {
  const { session } = await requireCommerceManage();
  const [customers, projects, users] = await Promise.all([
    db.crmCustomer.findMany({ where: await readableCustomerWhere(session), select: { id: true, name: true, code: true }, orderBy: { name: "asc" }, take: PICK_LIMIT }),
    db.spaceProject.findMany({
      where: await readableProjectWhere(session),
      select: { id: true, name: true, projectCode: true, space: { select: { name: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: PICK_LIMIT,
    }),
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const links =
    customers.length && projects.length
      ? await db.crmCustomerProject.findMany({
          where: { customerId: { in: customers.map((c) => c.id) }, projectId: { in: projects.map((p) => p.id) } },
          select: { customerId: true, projectId: true },
        })
      : [];
  return {
    customers: customers.map((c) => ({ value: c.id, label: codeLabel(c.code, c.name) })),
    projects: projects.map((p) => ({ value: p.id, label: `${codeLabel(p.projectCode, p.name)} (${p.space.name})` })),
    users: users.map((u) => ({ value: u.id, label: u.name })),
    customerProjects: buildCustomerProjectMap(links),
  };
}

/**
 * Kiểm khách / dự án / PIC tham chiếu: khách tồn tại + người lưu xem được space của khách; dự án tồn tại + xem được + đã gắn với khách
 * (OGS-292); PIC là nhân viên thật đang hoạt động. Lỗi → theo ô.
 */
async function checkRefs(session: AuthSession, v: { customerId: string; projectId: string; picUserId: string }): Promise<FieldErrors> {
  const errors: FieldErrors = {};
  const [customer, project, pic, link] = await Promise.all([
    db.crmCustomer.findUnique({ where: { id: v.customerId }, select: { spaceId: true } }),
    db.spaceProject.findFirst({ where: { AND: [await readableProjectWhere(session), { id: v.projectId }] }, select: { id: true } }),
    db.user.findFirst({ where: { ...humanUserWhere(), id: v.picUserId, locked: false }, select: { id: true } }),
    db.crmCustomerProject.findUnique({ where: { customerId_projectId: { customerId: v.customerId, projectId: v.projectId } }, select: { projectId: true } }),
  ]);
  if (!customer || !(await loadCustomerPolicy(session, customer.spaceId))) errors.customerId = "err.customerNotFound";
  if (!project) errors.projectId = "err.projectNotFound";
  // Khách hợp lệ + dự án xem được nhưng chưa gắn với khách → báo ở ô Dự án (OGS-292).
  else if (!errors.customerId && !link) errors.projectId = "err.projectNotOfCustomer";
  if (!pic) errors.picUserId = "err.picNotFound";
  return errors;
}

function revalidate() {
  revalidatePath("/commerce");
}

/** Tạo hồ sơ ở 1 tab. Dữ liệu sai → {ok:false, fieldErrors} (màn hình báo đúng ô). */
export async function createCommerceOps(tab: CommerceTab, input: unknown): Promise<OpsSaveResult> {
  const { session } = await requireCommerceManage();
  const type: CommerceOpsType = TAB_TYPE[assertTab(tab)];
  const parsed = parseOpsInput(type, input);
  if (!parsed.ok) return parsed;
  const refErrors = await checkRefs(session, parsed.value);
  if (Object.keys(refErrors).length) return { ok: false, fieldErrors: refErrors };
  const v = parsed.value;
  const row = await db.commerceOpsRecord.create({
    data: {
      type,
      name: v.name,
      customerId: v.customerId,
      projectId: v.projectId,
      picUserId: v.picUserId,
      details: v.details as Prisma.InputJsonValue,
      createdById: session.user.id,
    },
    select: { id: true },
  });
  revalidate();
  return { ok: true, id: row.id };
}

async function loadRecord(id: unknown) {
  if (!isId(id)) throw new ActionError(ct("msg.notFound"));
  const row = await db.commerceOpsRecord.findUnique({ where: { id }, select: { id: true, type: true } });
  if (!row) throw new ActionError(ct("msg.notFound"));
  return row;
}

/** Sửa hồ sơ (loại hồ sơ không đổi). */
export async function updateCommerceOps(id: string, input: unknown): Promise<OpsSaveResult> {
  const { session } = await requireCommerceManage();
  const record = await loadRecord(id);
  const parsed = parseOpsInput(record.type, input);
  if (!parsed.ok) return parsed;
  const refErrors = await checkRefs(session, parsed.value);
  if (Object.keys(refErrors).length) return { ok: false, fieldErrors: refErrors };
  const v = parsed.value;
  await db.commerceOpsRecord.update({
    where: { id: record.id },
    data: { name: v.name, customerId: v.customerId, projectId: v.projectId, picUserId: v.picUserId, details: v.details as Prisma.InputJsonValue },
  });
  revalidate();
  return { ok: true, id: record.id };
}

/** Lưu trữ (ẩn khỏi danh sách) / bỏ lưu trữ. Không có xoá cứng. */
export async function setCommerceOpsArchived(id: string, archived: boolean): Promise<void> {
  await requireCommerceManage();
  const record = await loadRecord(id);
  await db.commerceOpsRecord.update({ where: { id: record.id }, data: { archived: archived === true } });
  revalidate();
}
