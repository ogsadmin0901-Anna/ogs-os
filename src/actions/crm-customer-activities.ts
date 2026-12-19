"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma, type CustomerActivityType } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { changeLogWhere } from "@/lib/crm/customer-change-log-where";
import { assertSalesId, assertSpacePermission, requireSales, type SalesAccess } from "@/lib/sales/access";
import { spaceDeniedMessage } from "@/lib/permissions";
import { parseInput } from "@/lib/validations/goal";
import { vnDateFromYMD, vnDateOnly } from "@/lib/vn-time";
import { ActionError } from "@/lib/action-error";
import { customerCan, customerDeniedMessage } from "@/lib/crm/customer-permissions";
import {
  ALL_ACTIVITY_TYPES,
  DOCUMENT_KINDS,
  DOCUMENT_NAME_MAX,
  DOCUMENT_URL_MAX,
  DOCUMENTS_MAX,
  dedupeParticipants,
  documentUrlError,
  INTERACTION_TYPES,
  PARTICIPANT_NAME_MAX,
  PARTICIPANTS_MAX,
  type ActivityDocument,
  type StoredParticipant,
} from "@/lib/crm/customer-activity-model";
import {
  ACTIVITY_EXTRA_SELECT,
  EMPTY_EXTRAS,
  loadActivityExtras,
  type ActivityExtras,
  type ActivityViewer,
} from "@/lib/crm/customer-activity-server";
import { finishCustomerTask, linkCustomerTaskTx, planCustomerTask, visibleTaskId, writeCustomerTask, type CustomerTaskPlan } from "@/lib/crm/customer-task-server";

// Hoạt động chăm sóc khách (gọi, gặp, email, nhắn, ghé thăm, ghi chú) + việc cần làm tiếp, và lịch sử đổi
// thông tin khách — phục vụ trang khách hàng (khách hàng là trung tâm). Bình luận khách: src/actions/comments.ts.
// Quyền (docs/crm-sales/DESIGN.md — Quyền): xem = thành viên space CRM; GHI hoạt động / việc cần làm lên 1 khách = quyền
// sửa KHÁCH ĐÓ (khách mình phụ trách + "customer.edit_own", hoặc "customer.edit" — src/lib/crm/customer-permissions.ts);
// sửa / xoá hoạt động CỦA MÌNH = người tạo + "customer.edit_own" (có sẵn khi có "customer.edit"); người được giao việc
// tiếp theo luôn đánh dấu "đã làm" được; sửa hoạt động của người khác: không ai (chỉ người tạo, ADMIN); xoá của người
// khác = "customer.activity.delete".
// OGS-65 — tương tác: người tham gia, cam kết, link tài liệu (cờ "Hạn chế" — che ở máy chủ: src/lib/crm/customer-activity-server.ts),
// follow up = task chuẩn của OS (tạo mới / gắn task có sẵn). Tạo task + dòng nối khách ↔ task + tương tác ghi CÙNG MỘT GIAO DỊCH:
// kiểm quyền ở space gốc của task trước, lỗi bước nào thì không lưu gì. Không gửi email / thông báo ra ngoài (chỉ thông báo trong OS
// theo luật space khi tạo task, như mọi task).

const PAGE_SIZE = 30;
const ACTIVITY_TYPES = ALL_ACTIVITY_TYPES;
const DbNull = Prisma.DbNull;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ");

export interface CustomerActivityItem extends ActivityExtras {
  id: string;
  type: CustomerActivityType;
  title: string | null;
  note: string | null;
  /** ISO */
  occurredAt: string;
  dealId: string | null;
  /** "YYYY-MM-DD" */
  followUpAt: string | null;
  followUpNote: string | null;
  followUpBy: { id: string; name: string; avatarUrl?: string | null } | null;
  followUpDone: boolean;
  createdBy: { id: string; name: string; avatarUrl?: string | null };
  /** Người xem sửa được (người tạo có "customer.edit_own", hoặc ADMIN). Chỉ để ẩn nút — server kiểm lại. */
  canEdit: boolean;
  /** Người xem xoá được (của mình + "customer.edit_own", của người khác: "customer.activity.delete", ADMIN). */
  canDelete: boolean;
}

export interface CustomerChangeLogItem {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  user: { id: string; name: string; avatarUrl?: string | null };
  /** ISO */
  createdAt: string;
}

const activitySchema = z.object({
  type: z.enum(ACTIVITY_TYPES),
  title: z.string().trim().max(200).optional().nullable(),
  note: z.string().trim().max(5000).optional().nullable(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  dealId: z.string().min(1).max(40).optional().nullable(),
  followUpAt: ymd.optional().nullable(),
  followUpNote: z.string().trim().max(500).optional().nullable(),
  followUpById: z.string().min(1).max(40).optional().nullable(),
});

const idText = z.string().min(1).max(40);

const participantSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user"), id: idText }),
  z.strictObject({ kind: z.literal("contact"), id: idText }),
  z.strictObject({ kind: z.literal("text"), name: z.string().trim().min(1, "Nhập tên người tham gia").max(PARTICIPANT_NAME_MAX) }),
]);

const documentSchema = z.strictObject({
  kind: z.enum(DOCUMENT_KINDS),
  name: z.string().trim().max(DOCUMENT_NAME_MAX).optional().default(""),
  url: z.string().trim().max(DOCUMENT_URL_MAX + 10),
  restricted: z.boolean().optional().default(false),
});

/** Follow up: tạo task chuẩn mới (form OGS-61 — kiểm ở planCustomerTask) hoặc gắn task có sẵn. */
const followUpTaskSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("create"), task: z.unknown() }),
  z.strictObject({ mode: z.literal("link"), workItemId: idText }),
]);

const interactionFields = {
  participants: z.array(participantSchema).max(PARTICIPANTS_MAX, `Tối đa ${PARTICIPANTS_MAX} người tham gia`).optional(),
  commitment: z.string().trim().max(2000).optional().nullable(),
  documents: z.array(documentSchema).max(DOCUMENTS_MAX, `Tối đa ${DOCUMENTS_MAX} tài liệu`).optional(),
  followUpTask: followUpTaskSchema.optional().nullable(),
};

// Form mới chỉ có 4 loại (Họp / Gọi / Email / Ghi chú); sửa tương tác cũ vẫn giữ được loại cũ.
const createSchema = activitySchema.extend({ customerId: idText, type: z.enum(INTERACTION_TYPES), ...interactionFields });
const updateSchema = activitySchema.partial().extend({ followUpDone: z.boolean().optional(), ...interactionFields });

const SELECT = {
  ...ACTIVITY_EXTRA_SELECT,
  id: true,
  type: true,
  title: true,
  note: true,
  occurredAt: true,
  dealId: true,
  followUpAt: true,
  followUpNote: true,
  followUpDone: true,
  followUpBy: { select: { id: true, name: true, avatarUrl: true } },
  createdBy: { select: { id: true, name: true, avatarUrl: true } },
} as const;

type Row = {
  id: string;
  customerId: string;
  participants: Prisma.JsonValue | null;
  commitment: string | null;
  documents: Prisma.JsonValue | null;
  workItemId: string | null;
  type: CustomerActivityType;
  title: string | null;
  note: string | null;
  occurredAt: Date;
  dealId: string | null;
  followUpAt: Date | null;
  followUpNote: string | null;
  followUpDone: boolean;
  createdById: string;
  followUpBy: { id: string; name: string; avatarUrl: string | null } | null;
  createdBy: { id: string; name: string; avatarUrl: string | null };
};

/** Người tạo + "customer.edit_own" (ADMIN luôn được) — sửa hoạt động; người được giao chỉ đánh dấu đã làm. */
function canEditActivity(access: SalesAccess, createdById: string): boolean {
  return access.isAdmin || (createdById === access.userId && access.hasSpace("customer.edit_own"));
}

/** Xoá: của người khác cần "customer.activity.delete"; của mình như sửa. */
function canDeleteActivity(access: SalesAccess, createdById: string): boolean {
  return canEditActivity(access, createdById) || access.hasSpace("customer.activity.delete");
}

function shape(row: Row, access: SalesAccess, extras: ActivityExtras = EMPTY_EXTRAS): CustomerActivityItem {
  return {
    ...extras,
    id: row.id,
    type: row.type,
    title: row.title,
    note: row.note,
    occurredAt: row.occurredAt.toISOString(),
    dealId: row.dealId,
    followUpAt: row.followUpAt ? row.followUpAt.toISOString().slice(0, 10) : null,
    followUpNote: row.followUpNote,
    followUpBy: row.followUpBy,
    followUpDone: row.followUpDone,
    createdBy: row.createdBy,
    canEdit: canEditActivity(access, row.createdById),
    canDelete: canDeleteActivity(access, row.createdById),
  };
}

async function viewerOf(access: SalesAccess): Promise<ActivityViewer> {
  return { session: await requireAuth(), userId: access.userId, isSpaceAdmin: access.hasSpace("space.manage") };
}

/** Dòng → item kèm phần đọc thêm (người tham gia, tài liệu đã che, task follow up) — nạp gộp. */
async function shapeAll<R extends Row>(rows: readonly R[], access: SalesAccess): Promise<CustomerActivityItem[]> {
  const extras = await loadActivityExtras(await viewerOf(access), rows);
  return rows.map((r) => shape(r, access, extras.get(r.id)));
}

const CUSTOMER_NOT_FOUND = "Khách hàng không tồn tại hoặc đã bị xoá";
const ACTIVITY_NOT_FOUND = "Hoạt động không tồn tại hoặc đã bị xoá";

/**
 * Khách thuộc space nào → kiểm quyền thành viên space CRM. Không có khách và không phải thành viên space của khách cho
 * ra CÙNG 1 câu `notFound` (không lộ khách nào có thật).
 */
async function requireCustomer(
  customerId: unknown,
  notFound = CUSTOMER_NOT_FOUND,
): Promise<{ access: SalesAccess; customerId: string; ownerId: string | null }> {
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findUnique({ where: { id }, select: { spaceId: true, ownerId: true } });
  if (!customer) throw new ActionError(notFound);
  try {
    const access = await requireSales(customer.spaceId);
    // OGS-174: khách ngoài phạm vi xem theo vai trò → cùng câu "không tồn tại".
    if (!(await db.crmCustomer.count({ where: { AND: [{ id }, access.customerWhere] } }))) throw new ActionError(notFound);
    return { access, customerId: id, ownerId: customer.ownerId };
  } catch (err) {
    // requireSales (không truyền quyền) chỉ ném ActionError khi chưa đăng nhập / không phải thành viên / space không
    // phải CRM — cả 3 đều không được biết khách có tồn tại hay không.
    if (err instanceof ActionError) throw new ActionError(notFound);
    throw err;
  }
}

async function assertRefs(access: SalesAccess, data: { dealId?: string | null; followUpById?: string | null }) {
  if (data.dealId) {
    // Chỉ Deal của space này mà người dùng được xem (security level) — không gắn được deal bị ẩn.
    const deal = await db.workItem.findFirst({
      where: {
        AND: [
          { id: data.dealId, spaceId: access.spaceId, workItemType: { name: "Deal" } },
          access.itemWhere,
        ],
      },
      select: { id: true },
    });
    if (!deal) throw new ActionError("Deal không tồn tại trong space này hoặc bạn không có quyền xem");
  }
  if (data.followUpById) {
    const member = await db.spaceMember.findFirst({ where: { spaceId: access.spaceId, userId: data.followUpById }, select: { id: true } });
    if (!member) throw new ActionError("Người phụ trách việc tiếp theo phải là thành viên space");
  }
}

function revalidateCustomer(spaceId: string, customerId: string) {
  revalidatePath(`/spaces/${spaceId}/customers/${customerId}`);
  revalidatePath(`/spaces/${spaceId}/customers`);
}

/** Lọc việc tiếp theo ở tab Hoạt động: còn mở / quá hạn / đã xong. */
export type CustomerFollowUpFilter = "open" | "overdue" | "done";

const FOLLOW_UP_FILTERS: readonly CustomerFollowUpFilter[] = ["open", "overdue", "done"];

export async function getCustomerActivities(input: {
  customerId: string;
  page?: number;
  /** Lọc theo loại (CALL, MEETING…); bỏ trống = mọi loại. */
  type?: CustomerActivityType | null;
  followUp?: CustomerFollowUpFilter | null;
}): Promise<{ items: CustomerActivityItem[]; total: number }> {
  const { access, customerId } = await requireCustomer(input?.customerId);
  const page = Math.max(1, Math.floor(Number(input.page) || 1));
  const type = (ACTIVITY_TYPES as readonly string[]).includes(String(input.type)) ? (input.type as CustomerActivityType) : null;
  const followUp = FOLLOW_UP_FILTERS.includes(input.followUp as CustomerFollowUpFilter) ? (input.followUp as CustomerFollowUpFilter) : null;
  const where = {
    customerId,
    ...(type ? { type } : {}),
    ...(followUp === "open" ? { followUpDone: false, followUpAt: { not: null } } : {}),
    ...(followUp === "overdue" ? { followUpDone: false, followUpAt: { lt: vnDateOnly() } } : {}),
    ...(followUp === "done" ? { followUpDone: true, followUpAt: { not: null } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.customerActivity.findMany({
      where,
      select: SELECT,
      orderBy: { occurredAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.customerActivity.count({ where }),
  ]);
  return { items: await shapeAll(rows, access), total };
}

/** Việc cần làm còn mở của 1 khách (mọi người được giao), hạn sớm nhất trước — khối "Việc cần làm" trên dòng thời gian. */
export async function getCustomerFollowUps(input: { customerId: string }): Promise<CustomerActivityItem[]> {
  const { access, customerId } = await requireCustomer(input?.customerId);
  const rows = await db.customerActivity.findMany({
    where: { customerId, followUpDone: false, followUpAt: { not: null } },
    select: SELECT,
    orderBy: [{ followUpAt: "asc" }, { occurredAt: "desc" }],
    take: 50,
  });
  return shapeAll(rows, access);
}

type InteractionInput = {
  participants?: z.output<typeof participantSchema>[];
  documents?: z.output<typeof documentSchema>[];
  followUpTask?: z.output<typeof followUpTaskSchema> | null;
};

/** Người tham gia: nhân viên OS (còn trong hệ thống), đầu mối CỦA KHÁCH NÀY, tên gõ tự do. Lưu kèm tên lúc lưu. */
async function resolveParticipants(customerId: string, list: InteractionInput["participants"]): Promise<StoredParticipant[] | undefined> {
  if (list === undefined) return undefined;
  const userIds = list.flatMap((p) => (p.kind === "user" ? [p.id] : []));
  const contactIds = list.flatMap((p) => (p.kind === "contact" ? [p.id] : []));
  const [users, contacts] = await Promise.all([
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
    contactIds.length ? db.crmCustomerContact.findMany({ where: { id: { in: contactIds }, customerId }, select: { id: true, fullName: true } }) : [],
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const contactName = new Map(contacts.map((c) => [c.id, c.fullName]));
  const out: StoredParticipant[] = list.map((p) => {
    if (p.kind === "text") return { kind: "text", name: p.name.replace(/\s+/g, " ") };
    const name = p.kind === "user" ? userName.get(p.id) : contactName.get(p.id);
    if (name === undefined) throw new ActionError(p.kind === "user" ? "Người tham gia không còn trong hệ thống — bỏ ra rồi lưu lại" : "Đầu mối không thuộc khách này — bỏ ra rồi lưu lại");
    return { kind: p.kind, id: p.id, name };
  });
  return dedupeParticipants(out);
}

/** Link tài liệu: chỉ http(s) — báo đúng tài liệu sai (giao diện cũng báo ngay ở ô đó). */
function cleanDocuments(list: InteractionInput["documents"]): ActivityDocument[] | undefined {
  if (list === undefined) return undefined;
  return list.map((d, i) => {
    const error = documentUrlError(d.url);
    if (error) throw new ActionError(`Tài liệu ${i + 1}: ${error}`);
    return { kind: d.kind, name: d.name ?? "", url: d.url.trim(), restricted: d.restricted === true };
  });
}

const jsonList = (v: unknown[] | undefined) => (v === undefined ? undefined : v.length ? (v as Prisma.InputJsonValue) : DbNull);

/**
 * Follow up = task chuẩn của OS. Kiểm TRƯỚC giao dịch (chỉ đọc): tạo mới → planCustomerTask (quyền tạo ở space gốc, loại việc, Epic,
 * PIC là thành viên — bắt buộc PIC + Hạn); gắn task có sẵn → như linkCustomerTask (task người gọi xem được).
 */
async function planFollowUp(customer: { id: string; spaceId: string }, followUp: InteractionInput["followUpTask"]): Promise<FollowUpPlan | null> {
  if (!followUp) return null;
  const session = await requireAuth();
  // OGS-150: task follow up cũng luôn lưu vào space Clients của khách (loại Task).
  if (followUp.mode === "create") return { mode: "create", plan: await planCustomerTask(session, customer, followUp.task, { followUp: true }) };
  return { mode: "link", workItemId: await visibleTaskId(session, followUp.workItemId), userId: session.user.id };
}

type FollowUpPlan = { mode: "create"; plan: CustomerTaskPlan } | { mode: "link"; workItemId: string; userId: string };

/** Ghi task follow up (tạo mới / gắn) trong giao dịch → id task. */
async function writeFollowUp(tx: Prisma.TransactionClient, customerId: string, followUp: FollowUpPlan | null): Promise<{ workItemId: string | null; created: Awaited<ReturnType<typeof writeCustomerTask>> | null }> {
  if (!followUp) return { workItemId: null, created: null };
  if (followUp.mode === "create") {
    const created = await writeCustomerTask(tx, followUp.plan);
    return { workItemId: created.id, created };
  }
  await linkCustomerTaskTx(tx, customerId, followUp.workItemId, followUp.userId);
  return { workItemId: followUp.workItemId, created: null };
}

/** Sau giao dịch: automation / thông báo trong OS của task mới, làm mới trang task. */
async function finishFollowUp(followUp: FollowUpPlan | null, created: Awaited<ReturnType<typeof writeCustomerTask>> | null): Promise<void> {
  if (followUp?.mode === "create" && created) await finishCustomerTask(followUp.plan, created);
}

/**
 * Ghi hoạt động / việc cần làm: quyền sửa KHÁCH ĐÓ — khách mình phụ trách ("customer.edit_own") hoặc "customer.edit"
 * (Người xem không ghi được; Thành viên không ghi lên khách của người khác). Có follow up → tạo / gắn task + dòng nối khách ↔ task +
 * tương tác trong CÙNG MỘT GIAO DỊCH (AC5: lỗi thì không có tương tác, task hay dòng nối nào).
 */
export async function createCustomerActivity(input: unknown): Promise<CustomerActivityItem> {
  const data = parseInput(createSchema, input);
  const { access, customerId, ownerId } = await requireCustomer(data.customerId);
  if (!customerCan(access.hasSpace, access.userId, ownerId).edit) throw new ActionError(customerDeniedMessage(access.hasSpace, "edit"));
  await assertRefs(access, data);
  if (!data.title && !data.note) throw new ActionError("Nhập tiêu đề hoặc tóm tắt tương tác");
  const participants = await resolveParticipants(customerId, data.participants);
  const documents = cleanDocuments(data.documents);
  const followUp = await planFollowUp({ id: customerId, spaceId: access.spaceId }, data.followUpTask);

  const { row, created } = await db.$transaction(async (tx) => {
    const task = await writeFollowUp(tx, customerId, followUp);
    const row = await tx.customerActivity.create({
      data: {
        spaceId: access.spaceId,
        customerId,
        type: data.type,
        title: data.title || null,
        note: data.note || null,
        occurredAt: data.occurredAt ? new Date(data.occurredAt) : new Date(),
        dealId: data.dealId ?? null,
        followUpAt: data.followUpAt ? vnDateFromYMD(data.followUpAt) : null,
        followUpNote: data.followUpNote || null,
        followUpById: data.followUpById ?? (data.followUpAt ? access.userId : null),
        participants: jsonList(participants) ?? DbNull,
        commitment: data.commitment || null,
        documents: jsonList(documents) ?? DbNull,
        workItemId: task.workItemId,
        createdById: access.userId,
      },
      select: SELECT,
    });
    return { row, created: task.created };
  });
  await finishFollowUp(followUp, created);
  revalidateCustomer(access.spaceId, customerId);
  return (await shapeAll([row], access))[0];
}

/** Không có hoạt động và không phải thành viên space của khách → cùng 1 câu ACTIVITY_NOT_FOUND. */
async function loadForWrite(id: unknown) {
  const activityId = assertSalesId(id);
  const row = await db.customerActivity.findUnique({ where: { id: activityId }, select: { customerId: true, createdById: true, followUpById: true, workItemId: true } });
  if (!row) throw new ActionError(ACTIVITY_NOT_FOUND);
  const { access } = await requireCustomer(row.customerId, ACTIVITY_NOT_FOUND);
  return { activityId, row, access };
}

/**
 * Sửa: người tạo có "customer.edit_own" (hoặc ADMIN) — hoạt động của người khác không ai sửa được. Đánh dấu "đã làm"
 * việc tiếp theo (chỉ gửi `followUpDone`): thêm người được giao (kể cả khi không có quyền sửa khách). Chưa có task follow up thì thêm
 * được (tạo / gắn) — cùng giao dịch như lúc tạo.
 */
export async function updateCustomerActivity(id: string, input: unknown): Promise<CustomerActivityItem> {
  const { activityId, row, access } = await loadForWrite(id);
  const data = parseInput(updateSchema, input);
  const onlyDone = Object.keys(data).every((k) => k === "followUpDone");
  const assigneeTick = onlyDone && row.followUpById === access.userId;
  if (!assigneeTick && !access.isAdmin) {
    if (row.createdById !== access.userId) {
      throw new ActionError("Chỉ người tạo mới sửa được hoạt động này (người được giao chỉ đánh dấu đã làm)");
    }
    assertSpacePermission(access, "customer.edit_own");
  }
  await assertRefs(access, data);
  // Đã có task follow up (còn tồn tại) → không gắn thêm; task cũ đã bị xoá thì được gắn / tạo task mới thay.
  if (data.followUpTask && row.workItemId && (await db.workItem.count({ where: { id: row.workItemId } })) > 0) {
    throw new ActionError("Tương tác này đã có task follow up");
  }
  const participants = await resolveParticipants(row.customerId, data.participants);
  const documents = cleanDocuments(data.documents);
  const followUp = await planFollowUp({ id: row.customerId, spaceId: access.spaceId }, data.followUpTask);

  const { updated, created } = await db.$transaction(async (tx) => {
    const task = await writeFollowUp(tx, row.customerId, followUp);
    const updated = await tx.customerActivity.update({
      where: { id: activityId },
      data: {
        ...(data.type ? { type: data.type } : {}),
        ...(data.title !== undefined ? { title: data.title || null } : {}),
        ...(data.note !== undefined ? { note: data.note || null } : {}),
        ...(data.occurredAt ? { occurredAt: new Date(data.occurredAt) } : {}),
        ...(data.dealId !== undefined ? { dealId: data.dealId ?? null } : {}),
        ...(data.followUpAt !== undefined ? { followUpAt: data.followUpAt ? vnDateFromYMD(data.followUpAt) : null } : {}),
        ...(data.followUpNote !== undefined ? { followUpNote: data.followUpNote || null } : {}),
        ...(data.followUpById !== undefined ? { followUpById: data.followUpById ?? null } : {}),
        ...(data.followUpDone !== undefined ? { followUpDone: data.followUpDone } : {}),
        ...(participants !== undefined ? { participants: jsonList(participants) } : {}),
        ...(data.commitment !== undefined ? { commitment: data.commitment || null } : {}),
        ...(documents !== undefined ? { documents: jsonList(documents) } : {}),
        ...(task.workItemId ? { workItemId: task.workItemId } : {}),
      },
      select: SELECT,
    });
    return { updated, created: task.created };
  });
  await finishFollowUp(followUp, created);
  revalidateCustomer(access.spaceId, row.customerId);
  return (await shapeAll([updated], access))[0];
}

/** Xoá: của mình cần "customer.edit_own"; của người khác cần "customer.activity.delete" (ADMIN luôn được). */
export async function deleteCustomerActivity(id: string): Promise<{ id: string }> {
  const { activityId, row, access } = await loadForWrite(id);
  if (!canDeleteActivity(access, row.createdById)) {
    throw new ActionError(spaceDeniedMessage(row.createdById === access.userId ? "customer.edit_own" : "customer.activity.delete"));
  }
  await db.customerActivity.delete({ where: { id: activityId } });
  revalidateCustomer(access.spaceId, row.customerId);
  return { id: activityId };
}

/** Lịch sử đổi thông tin khách (mới nhất trước). */
export async function getCustomerChangeLogs(input: { customerId: string; page?: number }): Promise<{ items: CustomerChangeLogItem[]; total: number }> {
  const { customerId, access } = await requireCustomer(input?.customerId);
  const page = Math.max(1, Math.floor(Number(input.page) || 1));
  // OGS-59: không có quyền "Xem thông tin hoá đơn khách" → không thấy dòng đổi MST / tên xuất hoá đơn / địa chỉ thanh toán.
  const where = changeLogWhere(customerId, access.hasSpace("customer.billing.view"));
  const [rows, total] = await Promise.all([
    db.customerChangeLog.findMany({
      where,
      select: { id: true, field: true, oldValue: true, newValue: true, createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.customerChangeLog.count({ where }),
  ]);
  return { items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })), total };
}

/** Việc chăm sóc khách cần làm của tôi (đến hạn / quá hạn, chưa xong) trong space. */
export async function getMyCustomerFollowUps(spaceId: string): Promise<(CustomerActivityItem & { customer: { id: string; name: string } })[]> {
  const access = await requireSales(spaceId);
  const rows = await db.customerActivity.findMany({
    where: { spaceId: access.spaceId, followUpById: access.userId, followUpDone: false, followUpAt: { not: null } },
    select: { ...SELECT, customer: { select: { id: true, name: true } } },
    orderBy: { followUpAt: "asc" },
    take: 50,
  });
  const items = await shapeAll(rows, access);
  return rows.map((r, i) => ({ ...items[i], customer: r.customer }));
}
