"use server";

// Tab Video Booking của Commerce Operations (OGS-82 spec 04.7). Mỗi video có các phiên bản v1, v2… (chỉ lưu link file).
// Quyền (spec mục 8): xem = commerce.view; tạo / sửa / bắt đầu sản xuất / gửi bản / bàn giao / lưu trữ = commerce.manage;
// duyệt / yêu cầu sửa = CHỈ người duyệt của video (vẫn cần commerce.view). Video của dự án người xem không đọc được → không hiện.
// Luật (video-booking-model.ts): bản đã duyệt bị khoá (không sửa / xoá), mỗi lúc chỉ 1 bản chờ duyệt, số vòng = số bản đã gửi,
// vượt quota sửa chỉ gắn cờ. Gửi bản: khoá dòng video (FOR UPDATE) + unique (videoId, versionNo) — 2 người gửi cùng lúc chỉ 1 bản được tạo.

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isId } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { requireCommerceManage, requireCommerceView } from "@/lib/commerce/commerce-access";
import { bookingError, checkBookingRefs, filterOptionsOf } from "@/lib/commerce/booking-server";
import { dateToYmd, orNull, ymdToDate } from "@/lib/commerce/booking-form";
import {
  canEditVersion,
  canMarkDelivered,
  canReviewVersion,
  canStartProduction,
  canSubmitVersion,
  isVideoStatus,
  nextVersionNo,
  overRevisionQuota,
  parseReviewInput,
  parseVersionInput,
  parseVideoInput,
  reviewRounds,
  summarizeVideos,
  videoStatusAfterReview,
  videoStatusAfterVersionRemoved,
  type VideoRuleResult,
} from "@/lib/commerce/video-booking-model";
import type { BookingFilter, BookingSaveResult, VideoListResult, VideoRow } from "@/lib/commerce/booking-types";

const LIST_LIMIT = 500;

const videoInclude = {
  customer: { select: { id: true, name: true, code: true } },
  project: { select: { id: true, name: true, projectCode: true, spaceId: true } },
  pic: { select: { id: true, name: true } },
  reviewer: { select: { id: true, name: true } },
  versions: {
    include: { submittedBy: { select: { name: true } }, reviewedBy: { select: { name: true } } },
    orderBy: { versionNo: "desc" },
  },
} satisfies Prisma.CommerceVideoBookingInclude;

type VideoWithRefs = Prisma.CommerceVideoBookingGetPayload<{ include: typeof videoInclude }>;

function toRow(v: VideoWithRefs): VideoRow {
  const rounds = reviewRounds(v.versions);
  return {
    id: v.id,
    customer: v.customer,
    project: { id: v.project.id, name: v.project.name, code: v.project.projectCode, spaceId: v.project.spaceId },
    pic: v.pic,
    title: v.title,
    brief: v.brief ?? "",
    format: v.format ?? "",
    channel: v.channel ?? "",
    outputQty: v.outputQty,
    revisionQuota: v.revisionQuota,
    shotList: v.shotList ?? "",
    dueDate: dateToYmd(v.dueDate),
    reviewer: v.reviewer,
    usageRights: v.usageRights ?? "",
    status: v.status,
    archived: v.archived,
    rounds,
    overQuota: overRevisionQuota(rounds, v.revisionQuota),
    versions: v.versions.map((x) => ({
      id: x.id,
      versionNo: x.versionNo,
      fileUrl: x.fileUrl,
      note: x.note ?? "",
      submittedBy: x.submittedBy?.name ?? null,
      submittedAt: x.submittedAt.toISOString(),
      reviewStatus: x.reviewStatus,
      reviewedBy: x.reviewedBy?.name ?? null,
      reviewedAt: x.reviewedAt?.toISOString() ?? null,
      reviewNote: x.reviewNote ?? "",
    })),
    updatedAt: v.updatedAt.toISOString(),
  };
}

/** Danh sách video theo bộ lọc khách / dự án / PIC / trạng thái (+ số đếm, ngày bàn giao kế tiếp trên danh sách đã lọc). */
export async function listVideoBookings(filter: BookingFilter): Promise<VideoListResult> {
  const { session } = await requireCommerceView();
  const scope: Prisma.CommerceVideoBookingWhereInput = { project: await readableProjectWhere(session), ...(filter.archived ? {} : { archived: false }) };
  const where: Prisma.CommerceVideoBookingWhereInput = {
    AND: [
      scope,
      isId(filter.customerId) ? { customerId: filter.customerId } : {},
      isId(filter.projectId) ? { projectId: filter.projectId } : {},
      isId(filter.picUserId) ? { picUserId: filter.picUserId } : {},
      isVideoStatus(filter.status) ? { status: filter.status } : {},
    ],
  };
  const [videos, all] = await Promise.all([
    db.commerceVideoBooking.findMany({ where, include: videoInclude, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }], take: LIST_LIMIT }),
    db.commerceVideoBooking.findMany({
      where: scope,
      select: {
        customer: { select: { id: true, name: true, code: true } },
        project: { select: { id: true, name: true, projectCode: true } },
        pic: { select: { id: true, name: true } },
      },
      take: 5000,
    }),
  ]);
  const rows = videos.map(toRow);
  return { rows, summary: summarizeVideos(rows), options: filterOptionsOf(all), totalUnfiltered: all.length };
}

function revalidate() {
  revalidatePath("/commerce");
}

async function assertRule(result: VideoRuleResult): Promise<void> {
  if (!result.ok) throw await bookingError(result.error);
}

function dataOf(x: Extract<ReturnType<typeof parseVideoInput>, { ok: true }>["value"]) {
  return {
    customerId: x.customerId,
    projectId: x.projectId,
    picUserId: orNull(x.picUserId),
    title: x.title,
    brief: orNull(x.brief),
    format: orNull(x.format),
    channel: orNull(x.channel),
    outputQty: x.outputQty,
    revisionQuota: x.revisionQuota,
    shotList: orNull(x.shotList),
    dueDate: ymdToDate(x.dueDate),
    reviewerUserId: orNull(x.reviewerUserId),
    usageRights: orNull(x.usageRights),
  };
}

export async function createVideoBooking(input: unknown): Promise<BookingSaveResult> {
  const { session } = await requireCommerceManage();
  const parsed = parseVideoInput(input);
  if (!parsed.ok) return parsed;
  const refs = await checkBookingRefs(session, parsed.value);
  if (Object.keys(refs.errors).length) return { ok: false, fieldErrors: refs.errors };
  const row = await db.commerceVideoBooking.create({ data: { ...dataOf(parsed.value), status: "BRIEF", createdById: session.user.id }, select: { id: true } });
  revalidate();
  return { ok: true, id: row.id };
}

/** Video người dùng đọc được + các bản (để kiểm luật). */
async function loadVideo(session: AuthSession, id: unknown) {
  if (!isId(id)) throw await bookingError("msg.videoNotFound");
  const video = await db.commerceVideoBooking.findFirst({
    where: { id, project: await readableProjectWhere(session) },
    select: { id: true, status: true, reviewerUserId: true, versions: { select: { id: true, versionNo: true, reviewStatus: true } } },
  });
  if (!video) throw await bookingError("msg.videoNotFound");
  return video;
}

/** Sửa thông tin video (trạng thái không đổi ở đây). */
export async function updateVideoBooking(id: string, input: unknown): Promise<BookingSaveResult> {
  const { session } = await requireCommerceManage();
  const video = await loadVideo(session, id);
  const parsed = parseVideoInput(input);
  if (!parsed.ok) return parsed;
  const refs = await checkBookingRefs(session, parsed.value);
  if (Object.keys(refs.errors).length) return { ok: false, fieldErrors: refs.errors };
  await db.commerceVideoBooking.update({ where: { id: video.id }, data: dataOf(parsed.value) });
  revalidate();
  return { ok: true, id: video.id };
}

export async function setVideoBookingArchived(id: string, archived: boolean): Promise<void> {
  const { session } = await requireCommerceManage();
  const video = await loadVideo(session, id);
  await db.commerceVideoBooking.update({ where: { id: video.id }, data: { archived: archived === true } });
  revalidate();
}

/** "Bắt đầu sản xuất": Brief → Đang sản xuất. */
export async function startVideoProduction(id: string): Promise<void> {
  const { session } = await requireCommerceManage();
  const video = await loadVideo(session, id);
  await assertRule(canStartProduction(video));
  const res = await db.commerceVideoBooking.updateMany({ where: { id: video.id, status: "BRIEF" }, data: { status: "IN_PRODUCTION" } });
  if (res.count === 0) throw await bookingError("err.video.notBrief");
  revalidate();
}

/** Khoá dòng video trong giao dịch rồi đọc lại trạng thái + các bản (chống 2 người thao tác cùng lúc). */
async function lockVideo(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM commerce_video_booking WHERE id = ${id} FOR UPDATE`;
  return tx.commerceVideoBooking.findUniqueOrThrow({
    where: { id },
    select: { id: true, status: true, reviewerUserId: true, versions: { select: { id: true, versionNo: true, reviewStatus: true } } },
  });
}

/**
 * Gửi bản mới vN (N = lớn nhất + 1): mọi trạng thái trừ Đã bàn giao, phải có người duyệt, không có bản đang chờ. Các bản cũ giữ nguyên;
 * video về Chờ duyệt. Vượt quota sửa chỉ gắn cờ.
 */
export async function submitVideoVersion(videoId: string, input: unknown): Promise<BookingSaveResult> {
  const { session } = await requireCommerceManage();
  const video = await loadVideo(session, videoId);
  const parsed = parseVersionInput(input);
  if (!parsed.ok) return parsed;
  await assertRule(canSubmitVersion(video));
  let created: { id: string };
  try {
    created = await db.$transaction(async (tx) => {
      const fresh = await lockVideo(tx, video.id);
      const rule = canSubmitVersion(fresh);
      if (!rule.ok) throw await bookingError(rule.error);
      const version = await tx.commerceVideoVersion.create({
        data: {
          videoId: fresh.id,
          versionNo: nextVersionNo(fresh.versions),
          fileUrl: parsed.value.fileUrl,
          note: orNull(parsed.value.note),
          submittedById: session.user.id,
          reviewStatus: "PENDING",
        },
        select: { id: true },
      });
      await tx.commerceVideoBooking.update({ where: { id: fresh.id }, data: { status: "PENDING_REVIEW" } });
      return version;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw await bookingError("err.video.pendingExists");
    throw err;
  }
  revalidate();
  return { ok: true, id: created.id };
}

async function loadVersion(session: AuthSession, versionId: unknown) {
  if (!isId(versionId)) throw await bookingError("msg.versionNotFound");
  const version = await db.commerceVideoVersion.findFirst({
    where: { id: versionId, video: { project: await readableProjectWhere(session) } },
    select: { id: true, videoId: true, reviewStatus: true },
  });
  if (!version) throw await bookingError("msg.versionNotFound");
  return version;
}

/** Sửa link / ghi chú của 1 bản chưa duyệt. Bản đã duyệt → từ chối "Bản đã duyệt không sửa được". */
export async function updateVideoVersion(versionId: string, input: unknown): Promise<BookingSaveResult> {
  const { session } = await requireCommerceManage();
  const version = await loadVersion(session, versionId);
  await assertRule(canEditVersion(version));
  const parsed = parseVersionInput(input);
  if (!parsed.ok) return parsed;
  // Điều kiện reviewStatus ≠ APPROVED ngay trong câu UPDATE: bản vừa được duyệt bởi người khác cũng không bị ghi đè.
  const res = await db.commerceVideoVersion.updateMany({
    where: { id: version.id, reviewStatus: { not: "APPROVED" } },
    data: { fileUrl: parsed.value.fileUrl, note: orNull(parsed.value.note) },
  });
  if (res.count === 0) throw await bookingError("err.video.versionLocked");
  revalidate();
  return { ok: true, id: version.id };
}

/** Xoá 1 bản chưa duyệt (gửi nhầm). Bản đã duyệt → từ chối. Video đang chờ duyệt bản này → về trạng thái theo bản còn lại. */
export async function deleteVideoVersion(versionId: string): Promise<void> {
  const { session } = await requireCommerceManage();
  const version = await loadVersion(session, versionId);
  await assertRule(canEditVersion(version));
  await db.$transaction(async (tx) => {
    const fresh = await lockVideo(tx, version.videoId);
    const target = fresh.versions.find((v) => v.id === version.id);
    if (!target) return;
    const rule = canEditVersion(target);
    if (!rule.ok) throw await bookingError(rule.error);
    await tx.commerceVideoVersion.delete({ where: { id: version.id } });
    const remaining = fresh.versions.filter((v) => v.id !== version.id);
    const status = videoStatusAfterVersionRemoved(fresh.status, remaining);
    if (status !== fresh.status) await tx.commerceVideoBooking.update({ where: { id: fresh.id }, data: { status } });
  });
  revalidate();
}

/** Duyệt / yêu cầu sửa bản đang chờ — CHỈ người duyệt của video. Duyệt → bản bị khoá, video Đã duyệt; yêu cầu sửa → video Cần sửa. */
export async function reviewVideoVersion(versionId: string, input: unknown): Promise<void> {
  const { session } = await requireCommerceView();
  const version = await loadVersion(session, versionId);
  const parsed = parseReviewInput(input);
  if (!parsed.ok) throw await bookingError("msg.invalid");
  await db.$transaction(async (tx) => {
    const fresh = await lockVideo(tx, version.videoId);
    const rule = canReviewVersion(fresh, version.id, session.user.id);
    if (!rule.ok) throw await bookingError(rule.error);
    await tx.commerceVideoVersion.update({
      where: { id: version.id },
      data: { reviewStatus: parsed.value.decision, reviewedById: session.user.id, reviewedAt: new Date(), reviewNote: orNull(parsed.value.note) },
    });
    await tx.commerceVideoBooking.update({ where: { id: fresh.id }, data: { status: videoStatusAfterReview(parsed.value.decision) } });
  });
  revalidate();
}

/** Đánh dấu đã bàn giao — chỉ khi video Đã duyệt. */
export async function markVideoDelivered(id: string): Promise<void> {
  const { session } = await requireCommerceManage();
  const video = await loadVideo(session, id);
  await assertRule(canMarkDelivered(video));
  const res = await db.commerceVideoBooking.updateMany({ where: { id: video.id, status: "APPROVED" }, data: { status: "DELIVERED" } });
  if (res.count === 0) throw await bookingError("err.video.notApproved");
  revalidate();
}
