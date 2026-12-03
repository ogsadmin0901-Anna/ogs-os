import "server-only";
import { randomBytes } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, type HeadObjectCommandOutput } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AgentApiError } from "@/lib/agent/api";
import { editableRef, resolveTaskRef } from "@/lib/agent/task-ref";
import { assertWorkItemAccess, type AuthzSession } from "@/lib/authz";
import { db } from "@/lib/db";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";
import { r2Presigner } from "@/lib/r2-presigner";
import { displayFileName, keySafeFileName } from "@/lib/upload-route";
import {
  AGENT_VIDEO_MAX_BYTES,
  AGENT_VIDEO_TYPES,
  headProblem,
  parseVideoCompleteRequest,
  parseVideoUploadRequest,
  VIDEO_UPLOAD_URL_TTL_SECONDS,
  videoKeyExt,
  videoObjectKey,
  videoSignatureOk,
} from "@/lib/agent/video-upload-model";

// Video bằng chứng của bot tải thẳng lên R2 (luật + lý do: lib/agent/video-upload-model.ts). An toàn:
//  - Quyền = quyền gắn file vào việc (SỬA work item; mã subtask → sửa được subtask, file vào việc cha) — như POST …/attachments.
//  - Vé PUT: 1 key (128 bit ngẫu nhiên, đúng thư mục việc), hết hạn sau 5 phút, ký kèm Content-Type + Content-Length CHÍNH XÁC +
//    Content-Disposition + x-amz-meta-uploader = id bot → R2 từ chối (403) nếu gửi khác bất kỳ giá trị nào (không tải được file lớn hơn
//    dung lượng đã khai, không đổi loại). Bucket không cần CORS: bộ chạy PUT từ máy chủ.
//  - Hoàn tất: key phải đúng dạng của việc này; HEAD lại (đúng người tải, đúng loại theo đuôi, trong trần); đọc 1 KB đầu kiểm chữ ký
//    webm / mp4. Sai → xoá object (chỉ object của chính bot). Gọi lại cùng key → trả đính kèm đã có (bộ chạy thử lại không tạo trùng).
//  - Rủi ro còn lại (chấp nhận): object đã PUT mà chưa hoàn tất (bộ chạy chết giữa chừng) nằm lại trên R2, không gắn vào đâu — key ngẫu
//    nhiên, không ai đoán được, chưa có luật dọn tự động; trong hạn vé (5 phút) chính bot giữ vé PUT lại được nội dung khác lên key đã
//    hoàn tất (vẫn video/*, inline — không chạy script được). Số vé / bot chỉ giới hạn bởi rate limit chung của API agent (120 / phút).

const UPLOADER_META = "uploader";
const SNIFF_BYTES = 1024;

export interface VideoUploadTicket {
  key: string;
  uploadUrl: string;
  /** Header PHẢI gửi đúng nguyên văn kèm PUT (đã nằm trong chữ ký) — cộng Content-Length = fileSize. */
  headers: Record<string, string>;
  expiresInSec: number;
  maxBytes: number;
}

export interface TaskVideo {
  /** Id đính kèm (Attachment) — gửi demo vào group bằng id này (POST …/tasks/<mã>/demo). */
  id: string;
  fileUrl: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

/** Việc nhận file của mã `code` (subtask → việc cha) sau khi kiểm quyền gắn file. */
export async function attachmentWorkItemId(session: AuthzSession, code: string): Promise<string> {
  const ref = await resolveTaskRef(session, code);
  if (ref.kind === "workItem") return (await assertWorkItemAccess(session, ref.id, "edit")).id;
  await editableRef(session, ref);
  return ref.parentId;
}

/** Vé PUT cho 1 video. */
export async function presignTaskVideo(session: AuthzSession, code: string, body: unknown): Promise<VideoUploadTicket> {
  const parsed = parseVideoUploadRequest(body);
  if (!parsed.ok) throw new AgentApiError(parsed.status, parsed.error);
  const workItemId = await attachmentWorkItemId(session, code);
  const { fileName, ext, mimeType, fileSize } = parsed.value;
  const key = videoObjectKey(workItemId, Date.now(), randomBytes(16).toString("hex"), keySafeFileName(fileName, ext));
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: key,
    ContentType: mimeType,
    ContentLength: fileSize,
    ContentDisposition: "inline",
    Metadata: { [UPLOADER_META]: session.user.id },
  });
  const uploadUrl = await getSignedUrl(r2Presigner, command, {
    expiresIn: VIDEO_UPLOAD_URL_TTL_SECONDS,
    signableHeaders: new Set(["content-type", "content-length", "content-disposition"]),
    unhoistableHeaders: new Set([`x-amz-meta-${UPLOADER_META}`]),
  });
  return {
    key,
    uploadUrl,
    headers: { "content-type": mimeType, "content-disposition": "inline", [`x-amz-meta-${UPLOADER_META}`]: session.user.id },
    expiresInSec: VIDEO_UPLOAD_URL_TTL_SECONDS,
    maxBytes: AGENT_VIDEO_MAX_BYTES,
  };
}

async function headObject(key: string): Promise<HeadObjectCommandOutput | null> {
  try {
    return await r2.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404 || (err as { name?: string }).name === "NotFound") return null;
    console.error("[agent-video] HEAD thất bại:", key, err);
    throw new AgentApiError(502, "Không kiểm tra được video trên kho lưu trữ, thử lại sau");
  }
}

async function readHead(key: string): Promise<Uint8Array> {
  try {
    const res = await r2.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key, Range: `bytes=0-${SNIFF_BYTES - 1}` }));
    return res.Body ? await res.Body.transformToByteArray() : new Uint8Array();
  } catch (err) {
    console.error("[agent-video] đọc đầu video thất bại:", key, err);
    throw new AgentApiError(502, "Không kiểm tra được video trên kho lưu trữ, thử lại sau");
  }
}

async function deleteObject(key: string): Promise<void> {
  await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch((err: unknown) => console.error("[agent-video] xoá object thất bại:", key, err));
}

/** Tên hiển thị: tên bot gửi nếu đúng đuôi của key, không thì phần tên an toàn trong key. */
function shownName(raw: string, key: string, ext: string): string {
  const name = displayFileName(raw);
  return name.toLowerCase().endsWith(`.${ext}`) ? name : key.slice(key.lastIndexOf("/") + 1).replace(/^[^-]+-\d{13}-[0-9a-f]{32}-/, "");
}

/** Kiểm object đã PUT rồi gắn vào việc (Attachment, người tải = bot). Gọi lại cùng key → trả bản đã gắn. */
export async function completeTaskVideo(session: AuthzSession, code: string, body: unknown): Promise<TaskVideo> {
  const parsed = parseVideoCompleteRequest(body);
  if (!parsed.ok) throw new AgentApiError(parsed.status, parsed.error);
  const workItemId = await attachmentWorkItemId(session, code);
  const { key } = parsed.value;
  const ext = videoKeyExt(workItemId, key);
  const mimeType = ext ? AGENT_VIDEO_TYPES[ext] : undefined;
  if (!ext || !mimeType) throw new AgentApiError(400, "Key video không thuộc việc này");
  const fileUrl = `${R2_PUBLIC_URL}/${key}`;
  const select = { id: true, fileUrl: true, fileName: true, fileSize: true, mimeType: true } as const;
  const existing = await db.attachment.findFirst({ where: { workItemId, fileUrl }, select });
  if (existing) return existing;

  const head = await headObject(key);
  if (!head) throw new AgentApiError(404, "Chưa thấy video trên kho lưu trữ (chưa tải xong hoặc vé đã hết hạn)");
  const own = head.Metadata?.[UPLOADER_META] === session.user.id;
  const problem = headProblem({ contentType: head.ContentType, contentLength: head.ContentLength, uploader: head.Metadata?.[UPLOADER_META] }, { mimeType, userId: session.user.id, maxBytes: AGENT_VIDEO_MAX_BYTES });
  if (problem) {
    // Object của người khác: không gắn, KHÔNG xoá.
    if (own) await deleteObject(key);
    throw new AgentApiError(own ? 415 : 403, problem);
  }
  if (!videoSignatureOk(mimeType, await readHead(key))) {
    await deleteObject(key);
    throw new AgentApiError(415, "Nội dung file không phải video webm / mp4");
  }
  // Khoá theo key: 2 lần hoàn tất chạy chồng (bot thử lại sau khi quá giờ chờ) không tạo 2 dòng đính kèm.
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`agent-video:${key}`}))`;
    const again = await tx.attachment.findFirst({ where: { workItemId, fileUrl }, select });
    if (again) return again;
    return tx.attachment.create({
      data: { workItemId, fileName: shownName(parsed.value.fileName, key, ext), fileUrl, fileSize: head.ContentLength ?? 0, mimeType, uploadedById: session.user.id },
      select,
    });
  });
}
