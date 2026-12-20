import "server-only";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { r2, R2_BUCKET } from "@/lib/r2";
import { r2Presigner } from "@/lib/r2-presigner";
import { ActionError } from "@/lib/action-error";
import { truncateText } from "@/lib/corp-memory/model";
import { createMemoryFileVersion } from "@/lib/corp-memory/note-write";
import { ensureChildFolder, ensureMemoryFolders, ensureSpaceFolder } from "@/lib/corp-memory/store";
import { AUDIO_MAX_BYTES, audioTypeOf, buildAudioKey, isAudioKeyOf } from "./audio-model";
import { MEETING_FOLDER_NAME, meetingSourceRef, planMeetingFolder } from "./memory-target-model";
import { minutesFileName } from "./prompt-model";
import { MEETING_ERRORS, MeetingStepError } from "./status-model";
import type { PipelineRecording, PipelineStore } from "./pipeline";

// Ghi biên bản họp (OGS-165) — phần server nối Prisma + R2 + Bộ nhớ cho actions/meeting-recordings.ts và pipeline.ts.
// File ghi âm: presigned PUT (trình duyệt tải thẳng lên R2, ký kèm Content-Type, Content-Length CHÍNH XÁC và người tải) → HEAD lại khi
// Dừng (đúng key của lần ghi, đúng người tải, có dữ liệu). Soniox đọc bằng presigned GET 2 giờ. Bucket cần CORS PUT như tệp chat
// (docs/CHAT-ATTACHMENTS.md — cùng bộ header content-type / content-disposition / x-amz-meta-uploader).

const UPLOAD_URL_TTL_SECONDS = 30 * 60;
const READ_URL_TTL_SECONDS = 2 * 60 * 60;
const UPLOADER_META = "uploader";
const KEY_RANDOM_BYTES = 16;
const SUMMARY_MAX = 300;

const UPLOAD_MISSING = "File ghi âm chưa tải lên xong — bấm Dừng lại để tải lại";
const UPLOAD_INVALID = "File ghi âm không hợp lệ";
const UPLOAD_CHECK_FAILED = "Không kiểm tra được file ghi âm trên kho lưu trữ, vui lòng thử lại";
const UPLOAD_TOO_LARGE = "File ghi âm quá lớn";

export interface AudioUploadTicket {
  key: string;
  uploadUrl: string;
  /** Header trình duyệt PHẢI gửi đúng nguyên văn (đã nằm trong chữ ký). */
  headers: Record<string, string>;
}

/** Presigned PUT cho file ghi âm của lần ghi `recordingId` (người gọi đã kiểm quyền + trạng thái RECORDING). */
export async function presignAudioUpload(recordingId: string, userId: string, mimeType: string, size: number): Promise<AudioUploadTicket> {
  const type = audioTypeOf(mimeType);
  if (!type || !Number.isInteger(size) || size <= 0) throw new ActionError(UPLOAD_INVALID);
  if (size > AUDIO_MAX_BYTES) throw new ActionError(UPLOAD_TOO_LARGE);
  const key = buildAudioKey(recordingId, type.ext, Date.now(), randomBytes(KEY_RANDOM_BYTES).toString("hex"));
  const disposition = `attachment; filename="meeting.${type.ext}"`;
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: key,
    ContentType: type.mime,
    ContentLength: size,
    ContentDisposition: disposition,
    Metadata: { [UPLOADER_META]: userId },
  });
  const uploadUrl = await getSignedUrl(r2Presigner, command, {
    expiresIn: UPLOAD_URL_TTL_SECONDS,
    signableHeaders: new Set(["content-type"]),
    unhoistableHeaders: new Set([`x-amz-meta-${UPLOADER_META}`]),
  });
  return {
    key,
    uploadUrl,
    headers: { "content-type": type.mime, "content-disposition": disposition, [`x-amz-meta-${UPLOADER_META}`]: userId },
  };
}

/** File `key` đã nằm trên R2, đúng lần ghi, đúng người tải, có dữ liệu. Sai → ActionError. */
export async function verifyAudioUpload(recordingId: string, userId: string, key: unknown): Promise<string> {
  if (!isAudioKeyOf(recordingId, key)) throw new ActionError(UPLOAD_INVALID);
  let head;
  try {
    head = await r2.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404 || (err as { name?: string }).name === "NotFound") throw new ActionError(UPLOAD_MISSING);
    console.error("[meeting-minutes] HEAD file ghi âm lỗi:", key, err);
    throw new ActionError(UPLOAD_CHECK_FAILED);
  }
  if (head.Metadata?.[UPLOADER_META] !== userId || !head.ContentLength) throw new ActionError(UPLOAD_INVALID);
  return key;
}

async function audioReadUrl(key: string): Promise<string> {
  return getSignedUrl(r2Presigner, new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }), { expiresIn: READ_URL_TTL_SECONDS });
}

// ---------- Bộ nhớ ----------

/** Ghi / cập nhật file biên bản (khoá source "meeting" + sourceRef theo lần ghi) + 1 bản lịch sử (createMemoryFileVersion). */
async function saveMinutesFile(rec: PipelineRecording, markdown: string, summary: string): Promise<string> {
  const folders = rec.projectId ? await ensureMemoryFolders() : [];
  const plan = planMeetingFolder({ projectId: rec.projectId, spaceId: rec.spaceId }, folders);
  let parentId: string;
  if (plan.level === "project") parentId = plan.folderId;
  else {
    const space = await db.space.findUnique({ where: { id: plan.spaceId }, select: { id: true, key: true, name: true } });
    if (!space) throw new MeetingStepError(MEETING_ERRORS.noMemoryFolder);
    parentId = await ensureSpaceFolder(db, space);
  }
  const folderId = await ensureChildFolder(db, parentId, MEETING_FOLDER_NAME);
  const name = minutesFileName(rec.meeting.title, rec.meeting.startAt);
  const key = { source: "meeting", sourceRef: meetingSourceRef(rec.id) };
  const data = { folderId, name, contentMd: markdown, summary: truncateText(summary.replace(/\s+/g, " ").trim(), SUMMARY_MAX) };
  return db.$transaction(async (tx) => {
    const existing = await tx.memoryFile.findUnique({ where: { source_sourceRef: key }, select: { id: true } });
    const file = existing
      ? await tx.memoryFile.update({ where: { id: existing.id }, data: { ...data, updatedById: rec.startedById }, select: { id: true, name: true, contentMd: true } })
      : await tx.memoryFile.create({ data: { ...data, ...key, createdById: rec.startedById }, select: { id: true, name: true, contentMd: true } });
    await createMemoryFileVersion(tx, file, rec.startedById, "Biên bản họp từ ghi âm");
    return file.id;
  });
}

// ---------- Kho cho pipeline ----------

const PIPELINE_SELECT = {
  id: true,
  status: true,
  spaceId: true,
  projectId: true,
  startedById: true,
  audioKey: true,
  transcript: true,
  durationSec: true,
  startedBy: { select: { name: true } },
  timeBlock: {
    select: {
      title: true,
      startAt: true,
      endAt: true,
      user: { select: { name: true } },
      attendees: { select: { user: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
    },
  },
} as const;

export const prismaPipelineStore: PipelineStore = {
  async load(id) {
    const row = await db.meetingRecording.findUnique({ where: { id }, select: PIPELINE_SELECT });
    if (!row) return null;
    const block = row.timeBlock;
    const participants = [...new Set([block.user.name, ...block.attendees.map((a) => a.user.name)].map((n) => n.trim()).filter(Boolean))];
    return {
      id: row.id,
      status: row.status,
      spaceId: row.spaceId,
      projectId: row.projectId,
      startedById: row.startedById,
      audioKey: row.audioKey,
      transcript: row.transcript,
      meeting: {
        title: block.title,
        startAt: block.startAt,
        endAt: block.endAt,
        participants,
        recordedBy: row.startedBy.name,
        durationSec: row.durationSec,
      },
    };
  },
  async move(id, from, patch) {
    const result = await db.meetingRecording.updateMany({ where: { id, status: from }, data: patch });
    return result.count === 1;
  },
  audioUrl: audioReadUrl,
  saveMinutes: saveMinutesFile,
};
