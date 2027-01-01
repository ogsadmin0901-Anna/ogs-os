import "server-only";
import { randomBytes } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { R2_BUCKET } from "@/lib/r2";
import { r2Presigner } from "@/lib/r2-presigner";
import { rfc5987, type UploadResult } from "@/lib/upload-route";
import { OtError, roleApproveLevelOf } from "@/lib/attendance/ot-model";
import { CORRECTION_MSG, EVIDENCE_FOLDER, EVIDENCE_MAX, isEvidenceKeyOf } from "@/lib/attendance/attendance-correction-model";
import { managerUserIdsOf } from "@/lib/attendance/attendance-people-server";
import type { OtActor } from "@/lib/attendance/ot-server";

// OGS-423 — file bằng chứng của phiếu OT / đề nghị chỉnh công. Tải lên bằng cơ chế upload sẵn có (handleUpload —
// /api/upload-attendance-evidence): key ngẫu nhiên attendance-evidence/<userId>/<ms>-<32 hex>-<tên> (128 bit — không đoán được), ghi 1 dòng
// attendance_evidence CHƯA gắn phiếu. Lúc gửi phiếu, máy chủ chỉ nhận key do CHÍNH người gửi tải lên và chưa gắn phiếu nào (attachEvidence).
// Xem: /api/v1/attendance/evidence/<id> — kiểm quyền (canViewEvidence) rồi chuyển tới link R2 ký 5 phút. App không trả URL công khai.

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

const VIEW_URL_TTL_SECONDS = 5 * 60;
/** Số file tải lên mà chưa gắn phiếu tối đa / người (chặn tải rác). */
const UNATTACHED_MAX = 20;

// i18n-ignore — câu gốc máy chủ trả
export const EVIDENCE_UPLOAD_MSG = {
  noProfile: "Bạn chưa có hồ sơ nhân viên — nhờ Nhân sự tạo hồ sơ trước khi tải bằng chứng",
  tooManyUnattached: "Bạn đã tải nhiều file chưa dùng — gửi phiếu hoặc tải lại trang rồi thử lại",
} as const;

export function evidenceObjectKey(userId: string, safeName: string): string {
  return `${EVIDENCE_FOLDER}/${userId}/${Date.now()}-${randomBytes(16).toString("hex")}-${safeName}`;
}

/** Ai được tải bằng chứng: người có hồ sơ nhân viên (gửi OT / chỉnh công cho chính mình). Trả userId. */
export async function authorizeEvidenceUpload(userId: string): Promise<string> {
  const emp = await db.employee.findUnique({ where: { userId }, select: { id: true } });
  if (!emp) throw new ActionError(EVIDENCE_UPLOAD_MSG.noProfile);
  const loose = await db.attendanceEvidence.count({ where: { uploaderId: userId, otId: null, correctionId: null } });
  if (loose >= UNATTACHED_MAX) throw new ActionError(EVIDENCE_UPLOAD_MSG.tooManyUnattached);
  return userId;
}

/** Sau khi lưu R2: ghi dòng bằng chứng chưa gắn phiếu. */
export async function recordEvidence(userId: string, file: UploadResult): Promise<void> {
  await db.attendanceEvidence.create({
    data: { uploaderId: userId, fileKey: file.key, fileName: file.fileName.slice(0, 255), fileSize: file.fileSize, mimeType: file.mimeType },
  });
}

/**
 * Gắn file vào phiếu (trong transaction của việc gửi): mọi key phải do `userId` tải lên, chưa gắn phiếu nào; tổng file của phiếu ≤ 5.
 * Sai → lỗi 400, không gắn gì.
 */
export async function attachEvidence(
  tx: Tx,
  userId: string,
  keys: readonly string[],
  target: { otId: string } | { correctionId: string },
): Promise<void> {
  if (keys.length === 0) return;
  if (keys.some((k) => !isEvidenceKeyOf(userId, k))) throw new OtError(400, "evidence_invalid", CORRECTION_MSG.evidenceInvalid);
  const existing = await tx.attendanceEvidence.count({ where: target });
  if (existing + keys.length > EVIDENCE_MAX) throw new OtError(400, "evidence_invalid", CORRECTION_MSG.evidenceTooMany.replace("{max}", String(EVIDENCE_MAX)));
  const { count } = await tx.attendanceEvidence.updateMany({
    where: { fileKey: { in: [...keys] }, uploaderId: userId, otId: null, correctionId: null },
    data: target,
  });
  if (count !== keys.length) throw new OtError(400, "evidence_invalid", CORRECTION_MSG.evidenceInvalid);
}

export const EVIDENCE_SELECT = { id: true, fileName: true, fileSize: true, mimeType: true } as const;

/**
 * Người xem được file bằng chứng: người tải lên; người gửi phiếu; quản lý trực tiếp hợp lệ hiện tại của người gửi; người giữ cấp duyệt theo
 * vai (Nhân sự — cả OT lẫn chỉnh công; CEO — chỉ OT); người đã từng duyệt phiếu đó. File chưa gắn phiếu: chỉ người tải lên.
 */
export async function canViewEvidence(actor: OtActor, ev: { uploaderId: string; otId: string | null; correctionId: string | null }): Promise<boolean> {
  if (ev.uploaderId === actor.userId) return true;
  const roleLevel = roleApproveLevelOf(actor);
  if (ev.otId) {
    const ot = await db.otRequest.findUnique({ where: { id: ev.otId }, select: { userId: true, approvals: { select: { approverId: true } } } });
    if (!ot) return false;
    if (ot.userId === actor.userId || roleLevel !== null || ot.approvals.some((a) => a.approverId === actor.userId)) return true;
    return (await managerUserIdsOf([ot.userId])).get(ot.userId) === actor.userId;
  }
  if (ev.correctionId) {
    const c = await db.attendanceCorrection.findUnique({
      where: { id: ev.correctionId },
      select: { userId: true, mgrApproverId: true, hrApproverId: true },
    });
    if (!c) return false;
    if (c.userId === actor.userId || roleLevel === "hr" || c.mgrApproverId === actor.userId || c.hrApproverId === actor.userId) return true;
    return (await managerUserIdsOf([c.userId])).get(c.userId) === actor.userId;
  }
  return false;
}

/** Link GET ngắn hạn (gọi SAU khi đã kiểm quyền). Ảnh / PDF đã kiểm nội dung lúc tải lên → mở ngay trên trình duyệt. */
export async function presignEvidence(file: { fileKey: string; fileName: string }): Promise<string> {
  const ascii = file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET,
    Key: file.fileKey,
    ResponseContentDisposition: `inline; filename="${ascii}"; filename*=UTF-8''${rfc5987(file.fileName)}`,
    ResponseCacheControl: "private, no-store",
  });
  return getSignedUrl(r2Presigner, command, { expiresIn: VIEW_URL_TTL_SECONDS });
}
