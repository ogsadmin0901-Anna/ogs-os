"use server";

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertId } from "@/lib/ids";
import { assertCustomerCan, loadCustomerAccess } from "@/lib/crm/customer-access";
import { normalizeBriefHtml } from "@/lib/crm/customer-brief-html";
import { cleanBriefInput, decideBriefSave } from "@/lib/crm/customer-brief-model";

// Brief khách hàng (OGS-134) — khối đầu tab Tổng quan của hồ sơ khách.
//  - Quyền (customer-access.ts): xem brief / lịch sử / 1 bản = xem được khách (thành viên space của khách hoặc ADMIN); lưu / khôi phục
//    = sửa được khách ("customer.edit", hoặc "customer.edit_own" khi mình phụ trách). Kiểm ở đây, không chỉ ẩn nút.
//  - Lưu gửi kèm mã bản đang sửa (baseVersionId): đã có bản mới hơn → { status: "conflict" } (không ghi đè); nội dung không đổi →
//    { status: "unchanged" } (không tạo bản); còn lại thêm 1 bản (versionNo tăng dần) và đổi bản hiện tại — trong 1 giao dịch, khoá hàng
//    brief; 2 người tạo brief đầu tiên cùng lúc → người sau nhận "conflict" (unique customerId / versionNo).
//  - Khôi phục = lưu nội dung bản cũ thành bản mới (restoredFromVersionNo). Không ghi Lịch sử thay đổi của khách (spec Q5).
//  - Ảnh / video bị bỏ khi lưu (brief tắt tải ảnh). Ô Notes của khách chỉ đọc ở đây (gợi ý "Chuyển Notes vào Brief"), không sửa.

export interface CustomerBriefView {
  content: string;
  versionId: string | null;
  versionNo: number | null;
  updatedBy: { id: string; name: string } | null;
  /** ISO — giờ tạo bản hiện tại. */
  updatedAt: string | null;
}

export interface CustomerBriefData {
  brief: CustomerBriefView | null;
  /** Ô Notes cũ của khách (chữ thuần) — để gợi ý "Chuyển Notes vào Brief". */
  notes: string;
  canEdit: boolean;
}

export type CustomerBriefSaveResult =
  | { status: "saved"; brief: CustomerBriefView }
  | { status: "unchanged" }
  /** Đã có bản mới hơn bản đang sửa — `brief` = bản mới nhất (để báo ai vừa cập nhật). */
  | { status: "conflict"; brief: CustomerBriefView | null };

export interface CustomerBriefVersionItem {
  id: string;
  versionNo: number;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  restoredFromVersionNo: number | null;
  /** Là bản đang hiển thị. */
  current: boolean;
}

export interface CustomerBriefVersionDetail extends CustomerBriefVersionItem {
  content: string;
}

const BRIEF_INVALID = "Nội dung brief không hợp lệ hoặc quá dài";
const VERSION_NOT_FOUND = "Phiên bản brief không tồn tại — tải lại trang";
const VERSION_LIST_MAX = 1000;

const BRIEF_SELECT = {
  id: true,
  content: true,
  currentVersionId: true,
  updatedBy: { select: { id: true, name: true } },
} satisfies Prisma.CrmCustomerBriefSelect;

const VERSION_SELECT = {
  id: true,
  versionNo: true,
  createdAt: true,
  restoredFromVersionNo: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.CrmCustomerBriefVersionSelect;

type BriefRow = Prisma.CrmCustomerBriefGetPayload<{ select: typeof BRIEF_SELECT }>;
type VersionRow = Prisma.CrmCustomerBriefVersionGetPayload<{ select: typeof VERSION_SELECT }>;

async function shapeBrief(row: BriefRow | null, client: Prisma.TransactionClient = db): Promise<CustomerBriefView | null> {
  if (!row) return null;
  const version = row.currentVersionId
    ? await client.crmCustomerBriefVersion.findUnique({ where: { id: row.currentVersionId }, select: { versionNo: true, createdAt: true, createdBy: { select: { id: true, name: true } } } })
    : null;
  return {
    content: row.content,
    versionId: row.currentVersionId,
    versionNo: version?.versionNo ?? null,
    updatedBy: version?.createdBy ?? row.updatedBy,
    updatedAt: version?.createdAt.toISOString() ?? null,
  };
}

const shapeVersion = (v: VersionRow, currentId: string | null): CustomerBriefVersionItem => ({
  id: v.id,
  versionNo: v.versionNo,
  createdBy: v.createdBy,
  createdAt: v.createdAt.toISOString(),
  restoredFromVersionNo: v.restoredFromVersionNo,
  current: v.id === currentId,
});

async function viewAccess(customerId: unknown) {
  const session = await requireAuth();
  return { session, access: await loadCustomerAccess(session, customerId) };
}

async function editAccess(customerId: unknown) {
  const { session, access } = await viewAccess(customerId);
  assertCustomerCan(access, "edit");
  return { userId: session.user.id, customerId: access.customer.id };
}

function baseId(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  return assertId(raw, "Phiên bản");
}

/** Brief hiện tại + Notes cũ + cờ sửa được. */
export async function getCustomerBrief(customerId: string): Promise<CustomerBriefData> {
  const { access } = await viewAccess(customerId);
  const [row, customer] = await Promise.all([
    db.crmCustomerBrief.findUnique({ where: { customerId: access.customer.id }, select: BRIEF_SELECT }),
    db.crmCustomer.findUnique({ where: { id: access.customer.id }, select: { notes: true } }),
  ]);
  return { brief: await shapeBrief(row), notes: customer?.notes ?? "", canEdit: access.can.edit };
}

/** Thêm 1 bản (lưu hoặc khôi phục) theo luật decideBriefSave — xem đầu file. */
async function writeVersion(
  customerId: string,
  userId: string,
  content: string,
  baseVersionId: string | null,
  restoredFromVersionNo: number | null,
): Promise<CustomerBriefSaveResult> {
  const next = normalizeBriefHtml(content);
  try {
    return await db.$transaction(async (tx) => {
      // Khoá hàng brief (nếu đã có): 2 lượt lưu cùng lúc xếp hàng, lượt sau thấy bản mới hơn → conflict.
      await tx.$queryRaw`SELECT "id" FROM "crm_customer_brief" WHERE "customerId" = ${customerId} FOR UPDATE`;
      const current = await tx.crmCustomerBrief.findUnique({ where: { customerId }, select: BRIEF_SELECT });
      const decision = decideBriefSave(current, baseVersionId, next);
      if (decision === "conflict") return { status: "conflict", brief: await shapeBrief(current, tx) };
      if (decision === "unchanged") return { status: "unchanged" };
      const briefId = current?.id ?? (await tx.crmCustomerBrief.create({ data: { customerId, content: next, updatedById: userId }, select: { id: true } })).id;
      const last = await tx.crmCustomerBriefVersion.aggregate({ where: { briefId }, _max: { versionNo: true } });
      const version = await tx.crmCustomerBriefVersion.create({
        data: { briefId, versionNo: (last._max.versionNo ?? 0) + 1, content: next, createdById: userId, restoredFromVersionNo },
        select: { id: true },
      });
      const saved = await tx.crmCustomerBrief.update({
        where: { id: briefId },
        data: { content: next, currentVersionId: version.id, updatedById: userId },
        select: BRIEF_SELECT,
      });
      return { status: "saved", brief: (await shapeBrief(saved, tx)) as CustomerBriefView };
    });
  } catch (err) {
    // Người khác vừa tạo brief / bản cùng số → coi như có bản mới hơn.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const latest = await db.crmCustomerBrief.findUnique({ where: { customerId }, select: BRIEF_SELECT });
      return { status: "conflict", brief: await shapeBrief(latest) };
    }
    throw err;
  }
}

/** Lưu brief. `baseVersionId` = bản đang sửa (null khi chưa có bản nào). */
export async function saveCustomerBrief(customerId: string, input: { content: string; baseVersionId: string | null }): Promise<CustomerBriefSaveResult> {
  const { userId, customerId: id } = await editAccess(customerId);
  const content = cleanBriefInput(input?.content);
  if (content === null) throw new ActionError(BRIEF_INVALID);
  return writeVersion(id, userId, content, baseId(input?.baseVersionId), null);
}

/** Danh sách bản, mới nhất trước. */
export async function listCustomerBriefVersions(customerId: string): Promise<CustomerBriefVersionItem[]> {
  const { access } = await viewAccess(customerId);
  const brief = await db.crmCustomerBrief.findUnique({ where: { customerId: access.customer.id }, select: { id: true, currentVersionId: true } });
  if (!brief) return [];
  const rows = await db.crmCustomerBriefVersion.findMany({ where: { briefId: brief.id }, orderBy: { versionNo: "desc" }, select: VERSION_SELECT, take: VERSION_LIST_MAX });
  return rows.map((v) => shapeVersion(v, brief.currentVersionId));
}

async function findVersion(customerId: string, versionId: unknown) {
  const id = assertId(versionId, "Phiên bản");
  const row = await db.crmCustomerBriefVersion.findFirst({
    where: { id, brief: { customerId } },
    select: { ...VERSION_SELECT, content: true, brief: { select: { currentVersionId: true } } },
  });
  if (!row) throw new ActionError(VERSION_NOT_FOUND);
  return row;
}

/** 1 bản (kèm nội dung) — để so với bản hiện tại. */
export async function getCustomerBriefVersion(customerId: string, versionId: string): Promise<CustomerBriefVersionDetail> {
  const { access } = await viewAccess(customerId);
  const row = await findVersion(access.customer.id, versionId);
  return { ...shapeVersion(row, row.brief.currentVersionId), content: row.content };
}

/** Khôi phục bản cũ = lưu nội dung bản đó thành bản mới. Trùng nội dung hiện tại → "unchanged". */
export async function restoreCustomerBriefVersion(
  customerId: string,
  input: { versionId: string; baseVersionId: string | null },
): Promise<CustomerBriefSaveResult> {
  const { userId, customerId: id } = await editAccess(customerId);
  const version = await findVersion(id, input?.versionId);
  return writeVersion(id, userId, version.content, baseId(input?.baseVersionId), version.versionNo);
}
