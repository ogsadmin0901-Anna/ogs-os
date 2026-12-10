"use server";

// Tab Affiliate / KOL / UGC của Commerce Operations (OGS-82 spec 04.6). Kanban 6 cột: Brief → Shortlist → Sample → Duyệt → Đăng → Báo cáo.
// Quyền (spec mục 8): xem = commerce.view; tạo / sửa / chuyển / lưu trữ = commerce.manage (requireCommerce* — chặn luôn agent / MCP).
// Phí / hoa hồng: chỉ finance.view HOẶC người phụ trách dự án của thẻ (creatorFeeCheckerOf) — loader trả null khi không có quyền,
// action bỏ qua trường phí của người không có quyền (giữ giá trị cũ). Thẻ của dự án người xem không đọc được → không hiện.
// Đổi trạng thái CHỈ qua moveCreatorBooking (mỗi lần = 1 dòng lịch sử). Không xoá cứng — chỉ lưu trữ.

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isId } from "@/lib/authz";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { requireCommerceManage, requireCommerceView } from "@/lib/commerce/commerce-access";
import { bookingError, checkBookingRefs, creatorFeeCheckerOf, filterOptionsOf } from "@/lib/commerce/booking-server";
import { orNull, ymdToDate, dateToYmd } from "@/lib/commerce/booking-form";
import {
  canMoveCreator,
  creatorMissingPostUrl,
  isCreatorStatus,
  mergeCreatorFeeOnSave,
  nextSortOrder,
  parseCreatorInput,
  redactCreatorFee,
  summarizeCreators,
} from "@/lib/commerce/creator-booking-model";
import type { BookingFilter, BookingSaveResult, CreatorCardRow, CreatorFeeScope, CreatorListResult, CreatorLogRow } from "@/lib/commerce/booking-types";

const LIST_LIMIT = 1000;

const cardInclude = {
  customer: { select: { id: true, name: true, code: true } },
  project: { select: { id: true, name: true, projectCode: true, spaceId: true, ownerId: true } },
  pic: { select: { id: true, name: true } },
} satisfies Prisma.CommerceCreatorBookingInclude;

type CardWithRefs = Prisma.CommerceCreatorBookingGetPayload<{ include: typeof cardInclude }>;

const numOrNull = (d: Prisma.Decimal | null): number | null => (d === null ? null : Number(d));

function toRow(c: CardWithRefs, feeVisible: boolean): CreatorCardRow {
  const base = {
    id: c.id,
    customer: c.customer,
    project: { id: c.project.id, name: c.project.name, code: c.project.projectCode, spaceId: c.project.spaceId },
    pic: c.pic,
    creatorName: c.creatorName,
    contact: c.contact ?? "",
    product: c.product ?? "",
    deliverables: c.deliverables ?? "",
    sampleQty: c.sampleQty,
    sampleSentAt: dateToYmd(c.sampleSentAt),
    sampleReceivedAt: dateToYmd(c.sampleReceivedAt),
    approvedAt: dateToYmd(c.approvedAt),
    feeVnd: numOrNull(c.feeVnd),
    commissionPct: numOrNull(c.commissionPct),
    usageRights: c.usageRights ?? "",
    postUrl: c.postUrl ?? "",
    status: c.status,
    sortOrder: c.sortOrder,
    archived: c.archived,
    missingPostUrl: creatorMissingPostUrl({ status: c.status, postUrl: c.postUrl }),
    updatedAt: c.updatedAt.toISOString(),
  };
  // Bỏ số phí ngay tại đây — dữ liệu gửi xuống trình duyệt không chứa phí khi không có quyền.
  return redactCreatorFee(base, feeVisible);
}

/** Bảng kanban theo bộ lọc khách / dự án / PIC / trạng thái (+ số đếm, cờ, chi phí đã duyệt tính trên danh sách đã lọc). */
export async function listCreatorBookings(filter: BookingFilter): Promise<CreatorListResult> {
  const { session } = await requireCommerceView();
  const readable = await readableProjectWhere(session);
  const scope: Prisma.CommerceCreatorBookingWhereInput = { project: readable, ...(filter.archived ? {} : { archived: false }) };
  const where: Prisma.CommerceCreatorBookingWhereInput = {
    AND: [
      scope,
      isId(filter.customerId) ? { customerId: filter.customerId } : {},
      isId(filter.projectId) ? { projectId: filter.projectId } : {},
      isId(filter.picUserId) ? { picUserId: filter.picUserId } : {},
      isCreatorStatus(filter.status) ? { status: filter.status } : {},
    ],
  };
  const [cards, all, fee] = await Promise.all([
    db.commerceCreatorBooking.findMany({ where, include: cardInclude, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: LIST_LIMIT }),
    db.commerceCreatorBooking.findMany({
      where: scope,
      select: {
        customer: { select: { id: true, name: true, code: true } },
        project: { select: { id: true, name: true, projectCode: true } },
        pic: { select: { id: true, name: true } },
      },
      take: 5000,
    }),
    creatorFeeCheckerOf(session.user.id),
  ]);
  const rows = cards.map((c) => toRow(c, fee.canSee(c.project.ownerId)));
  return { cards: rows, summary: summarizeCreators(rows), options: filterOptionsOf(all), totalUnfiltered: all.length };
}

/** Form thẻ: người sửa được nhập phí cho dự án nào (finance.view = mọi dự án; còn lại = dự án mình phụ trách). */
export async function getCreatorFeeScope(): Promise<CreatorFeeScope> {
  const { session } = await requireCommerceManage();
  const fee = await creatorFeeCheckerOf(session.user.id);
  if (fee.financeView) return { financeView: true, ownedProjectIds: [] };
  const owned = await db.spaceProject.findMany({
    where: { AND: [await readableProjectWhere(session), { ownerId: session.user.id }] },
    select: { id: true },
    take: 2000,
  });
  return { financeView: false, ownedProjectIds: owned.map((p) => p.id) };
}

function revalidate() {
  revalidatePath("/commerce");
}

function dataOf(v: ReturnType<typeof parseCreatorInput> & { ok: true }) {
  const x = v.value;
  return {
    customerId: x.customerId,
    projectId: x.projectId,
    picUserId: orNull(x.picUserId),
    creatorName: x.creatorName,
    contact: orNull(x.contact),
    product: orNull(x.product),
    deliverables: orNull(x.deliverables),
    sampleQty: x.sampleQty,
    sampleSentAt: ymdToDate(x.sampleSentAt),
    sampleReceivedAt: ymdToDate(x.sampleReceivedAt),
    approvedAt: ymdToDate(x.approvedAt),
    usageRights: orNull(x.usageRights),
    postUrl: orNull(x.postUrl),
  };
}

/** Tạo thẻ ở cột Brief (cuối cột). Dữ liệu sai → {ok:false, fieldErrors}. */
export async function createCreatorBooking(input: unknown): Promise<BookingSaveResult> {
  const { session } = await requireCommerceManage();
  const parsed = parseCreatorInput(input);
  if (!parsed.ok) return parsed;
  const refs = await checkBookingRefs(session, parsed.value);
  if (Object.keys(refs.errors).length) return { ok: false, fieldErrors: refs.errors };
  const fee = await creatorFeeCheckerOf(session.user.id);
  const money = mergeCreatorFeeOnSave(parsed.value, null, fee.canSee(refs.projectOwnerId));
  const row = await db.$transaction(async (tx) => {
    const last = await tx.commerceCreatorBooking.aggregate({ where: { status: "BRIEF" }, _max: { sortOrder: true } });
    return tx.commerceCreatorBooking.create({
      data: {
        ...dataOf(parsed),
        feeVnd: money.feeVnd,
        commissionPct: money.commissionPct,
        status: "BRIEF",
        sortOrder: nextSortOrder(last._max.sortOrder === null ? [] : [last._max.sortOrder]),
        createdById: session.user.id,
      },
      select: { id: true },
    });
  });
  revalidate();
  return { ok: true, id: row.id };
}

/** Thẻ người dùng đọc được (dự án đọc được) — không có → lỗi "không tồn tại". */
async function loadCard(session: Awaited<ReturnType<typeof requireCommerceView>>["session"], id: unknown) {
  if (!isId(id)) throw await bookingError("msg.cardNotFound");
  const card = await db.commerceCreatorBooking.findFirst({
    where: { id, project: await readableProjectWhere(session) },
    select: { id: true, status: true, feeVnd: true, commissionPct: true, project: { select: { ownerId: true } } },
  });
  if (!card) throw await bookingError("msg.cardNotFound");
  return card;
}

/**
 * Sửa thẻ (trạng thái KHÔNG đổi ở đây — dùng moveCreatorBooking). Phí / hoa hồng: người sửa phải thấy được phí ở cả dự án cũ lẫn dự án
 * mới, không thì giữ giá trị cũ.
 */
export async function updateCreatorBooking(id: string, input: unknown): Promise<BookingSaveResult> {
  const { session } = await requireCommerceManage();
  const card = await loadCard(session, id);
  const parsed = parseCreatorInput(input);
  if (!parsed.ok) return parsed;
  const refs = await checkBookingRefs(session, parsed.value);
  if (Object.keys(refs.errors).length) return { ok: false, fieldErrors: refs.errors };
  const fee = await creatorFeeCheckerOf(session.user.id);
  const canSeeFee = fee.canSee(card.project.ownerId) && fee.canSee(refs.projectOwnerId);
  const money = mergeCreatorFeeOnSave(parsed.value, { feeVnd: numOrNull(card.feeVnd), commissionPct: numOrNull(card.commissionPct) }, canSeeFee);
  await db.commerceCreatorBooking.update({
    where: { id: card.id },
    data: { ...dataOf(parsed), feeVnd: money.feeVnd, commissionPct: money.commissionPct },
  });
  revalidate();
  return { ok: true, id: card.id };
}

/** Chuyển thẻ sang cột khác (tới / lùi / nhảy cột) — đặt cuối cột đích, ghi 1 dòng lịch sử (từ, đến, người, lúc). */
export async function moveCreatorBooking(id: string, toStatus: string): Promise<void> {
  const { session } = await requireCommerceManage();
  const card = await loadCard(session, id);
  if (!isCreatorStatus(toStatus)) throw await bookingError("err.choice");
  if (!canMoveCreator(card.status, toStatus)) return;
  await db.$transaction(async (tx) => {
    // Khoá dòng thẻ: 2 người kéo cùng lúc → lần sau đọc trạng thái mới, lịch sử luôn nối đúng "từ".
    const locked = await tx.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM commerce_creator_booking WHERE id = ${card.id} FOR UPDATE`;
    const from = locked[0]?.status;
    if (!isCreatorStatus(from) || from === toStatus) return;
    const last = await tx.commerceCreatorBooking.aggregate({ where: { status: toStatus }, _max: { sortOrder: true } });
    await tx.commerceCreatorBooking.update({
      where: { id: card.id },
      data: { status: toStatus, sortOrder: nextSortOrder(last._max.sortOrder === null ? [] : [last._max.sortOrder]) },
    });
    await tx.commerceCreatorStatusLog.create({ data: { bookingId: card.id, fromStatus: from, toStatus, userId: session.user.id } });
  });
  revalidate();
}

/** Lưu trữ (ẩn khỏi bảng) / bỏ lưu trữ. Không có xoá cứng. */
export async function setCreatorBookingArchived(id: string, archived: boolean): Promise<void> {
  const { session } = await requireCommerceManage();
  const card = await loadCard(session, id);
  await db.commerceCreatorBooking.update({ where: { id: card.id }, data: { archived: archived === true } });
  revalidate();
}

/** Lịch sử chuyển trạng thái của 1 thẻ, mới nhất trước. */
export async function getCreatorBookingHistory(id: string): Promise<CreatorLogRow[]> {
  const { session } = await requireCommerceView();
  const card = await loadCard(session, id);
  const logs = await db.commerceCreatorStatusLog.findMany({
    where: { bookingId: card.id },
    include: { user: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 500,
  });
  return logs.map((l) => ({ id: l.id, fromStatus: l.fromStatus, toStatus: l.toStatus, userName: l.user?.name ?? null, createdAt: l.createdAt.toISOString() }));
}
