import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type HeadObjectCommandOutput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { r2, R2_BUCKET } from "@/lib/r2";
import { r2Presigner } from "@/lib/r2-presigner";
import { ActionError } from "@/lib/action-error";
import { displayFileName, keySafeFileName, rfc5987 } from "@/lib/upload-route";
import {
  CHAT_MAX_ATTACHMENTS,
  chatFileProblem,
  chatFileRule,
  chatKeyExtension,
  fileExtension,
  type ChatAttachmentKind,
} from "@/lib/chat-attachments";
import { sniffMismatch } from "@/lib/chat-attachments-sniff";

// Lưu trữ R2 cho file chat. Server-only, KHÔNG "use server".
//
// Key: `chat/<channelId>/<ms>-<32 hex ngẫu nhiên>-<tên an toàn>` (thư mục chat/, xem bảng ở lib/upload-route). 128 bit
// ngẫu nhiên → không đoán được key dù bucket có domain công khai. App KHÔNG lưu / trả URL công khai cho tệp chat: mọi
// lượt xem / tải đi qua presignChatView sau khi kiểm quyền đọc kênh (route /api/chat/attachments/<id>).
// Tải lên: presigned PUT ký kèm Content-Type, Content-Length CHÍNH XÁC, Content-Disposition và
// x-amz-meta-uploader = id người xin URL → R2 từ chối (403) nếu trình duyệt gửi khác bất kỳ giá trị nào.
// Gắn vào tin (verifyChatUploads): HEAD lại object — đúng thư mục kênh, đúng người tải, đúng Content-Type theo đuôi,
// dung lượng trong hạn mức; rồi đọc 1KB đầu (GET Range) kiểm magic bytes (ảnh / video / pdf / office / zip). Sai
// kiểu / nội dung → xoá object. Xem / tải: presigned GET ngắn hạn (route /api/chat/attachments/<id> kiểm quyền trước).
// Đuôi lạ (EXC-1973: html, svg, rar…): lưu application/octet-stream + attachment, xem cũng chỉ tải về (không inline).
//
// Bucket cần CORS cho origin của app (PUT, header content-type / content-disposition / x-amz-meta-uploader) —
// JSON mẫu: docs/CHAT-ATTACHMENTS.md.

const FOLDER = "chat";
const KEY_MAX = 500;
/** Byte ngẫu nhiên trong mỗi key (16 byte = 128 bit, viết 32 ký tự hex). */
const KEY_RANDOM_BYTES = 16;
/** `<ms>-<32 hex>-<tên an toàn>` (keySafeFileName: tối đa 100 ký tự thân + đuôi). */
const KEY_TAIL_RE = /^\d{13}-[0-9a-f]{32}-[A-Za-z0-9._-]{1,120}$/;
const UPLOAD_URL_TTL_SECONDS = 15 * 60;
/** Link xem có hiệu lực ≥ 60 phút; thời điểm ký làm tròn 10 phút → URL ổn định để trình duyệt cache ảnh. */
const VIEW_URL_TTL_SECONDS = 70 * 60;
const VIEW_SIGN_BUCKET_MS = 10 * 60 * 1000;
const UPLOADER_META = "uploader";
const DELETE_CONCURRENCY = 20;

const INVALID_FILE = "Tệp đính kèm không hợp lệ";
const MISSING_FILE = "Tệp chưa tải lên xong hoặc đã bị xoá, vui lòng tải lại";
const CHECK_FAILED = "Không kiểm tra được tệp trên kho lưu trữ, vui lòng thử lại";
const ALREADY_SENT = "Tệp này đã được gửi trong một tin nhắn khác";

// Client riêng để KÝ URL (lib/r2-presigner): SDK mới mặc định thêm checksum CRC32 vào presigned PUT → R2 từ chối upload.
const presigner = r2Presigner;

export const chatKeyPrefix = (channelId: string): string => `${FOLDER}/${channelId}/`;

/** `key` là object chat của ĐÚNG kênh này (đúng dạng key do presignChatUpload sinh). */
export function isChatKeyOf(channelId: string, key: unknown): key is string {
  if (typeof key !== "string" || key.length > KEY_MAX) return false;
  const prefix = chatKeyPrefix(channelId);
  return key.startsWith(prefix) && KEY_TAIL_RE.test(key.slice(prefix.length));
}

/** Kênh của 1 key chat hợp lệ, ngược lại null. */
export function channelOfChatKey(key: unknown): string | null {
  if (typeof key !== "string") return null;
  const match = /^chat\/([A-Za-z0-9_-]{1,40})\//.exec(key);
  return match && isChatKeyOf(match[1], key) ? match[1] : null;
}

/** Tên ASCII an toàn trong key (bỏ `<ms>-<hex>-`) — dùng cho filename="…" của Content-Disposition. */
const keyFileName = (key: string): string => key.slice(key.lastIndexOf("/") + 1).replace(/^\d+-[0-9a-f]+-/, "");

function attachmentDisposition(fileName: string, key: string): string {
  return `attachment; filename="${keyFileName(key)}"; filename*=UTF-8''${rfc5987(fileName)}`;
}

/** Tên an toàn trong key. Đuôi lạ không hợp key (không đuôi, có dấu…) → đuôi `keyExt` ("bin"); tên thật vẫn giữ ở filename*. */
function chatKeyFileName(fileName: string, ext: string, keyExt: string): string {
  if (ext === keyExt) return keySafeFileName(fileName, ext);
  const stem = ext ? fileName.slice(0, fileName.length - ext.length - 1) : fileName;
  return keySafeFileName(`${stem}.${keyExt}`, keyExt);
}

export interface ChatUploadTicket {
  key: string;
  uploadUrl: string;
  /** Header trình duyệt PHẢI gửi đúng nguyên văn (đã nằm trong chữ ký). */
  headers: Record<string, string>;
  /** Tên hiển thị đã chuẩn hoá — client gửi lại đúng tên này khi sendMessage. */
  fileName: string;
  kind: ChatAttachmentKind;
  mimeType: string;
  fileSize: number;
}

/** Presigned PUT cho 1 tệp (người gọi đã kiểm quyền gửi vào kênh). */
export async function presignChatUpload(channelId: string, userId: string, rawName: string, fileSize: number): Promise<ChatUploadTicket> {
  const fileName = displayFileName(rawName);
  const problem = chatFileProblem(fileName, fileSize);
  const rule = chatFileRule(fileName);
  if (problem || !rule) throw new ActionError(problem ?? INVALID_FILE);

  const random = randomBytes(KEY_RANDOM_BYTES).toString("hex");
  const key = `${chatKeyPrefix(channelId)}${Date.now()}-${random}-${chatKeyFileName(fileName, rule.ext, chatKeyExtension(rule))}`;
  const disposition = rule.kind === "FILE" ? attachmentDisposition(fileName, key) : "inline";
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: key,
    ContentType: rule.mime,
    ContentLength: fileSize,
    ContentDisposition: disposition,
    Metadata: { [UPLOADER_META]: userId },
  });
  const uploadUrl = await getSignedUrl(presigner, command, {
    expiresIn: UPLOAD_URL_TTL_SECONDS,
    signableHeaders: new Set(["content-type"]),
    unhoistableHeaders: new Set([`x-amz-meta-${UPLOADER_META}`]),
  });
  return {
    key,
    uploadUrl,
    headers: { "content-type": rule.mime, "content-disposition": disposition, [`x-amz-meta-${UPLOADER_META}`]: userId },
    fileName,
    kind: rule.kind,
    mimeType: rule.mime,
    fileSize,
  };
}

async function headObject(key: string): Promise<HeadObjectCommandOutput | null> {
  try {
    return await r2.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404 || (err as { name?: string }).name === "NotFound") return null;
    console.error("[chat-files] HEAD thất bại:", key, err);
    throw new ActionError(CHECK_FAILED);
  }
}

async function readHead(key: string, bytes: number): Promise<Uint8Array> {
  try {
    const res = await r2.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key, Range: `bytes=0-${bytes - 1}` }));
    return res.Body ? await res.Body.transformToByteArray() : new Uint8Array();
  } catch (err) {
    console.error("[chat-files] đọc đầu tệp thất bại:", key, err);
    throw new ActionError(CHECK_FAILED);
  }
}

const MEDIA_DIMENSION_MAX = 100_000;
const VIDEO_DURATION_MAX_SEC = 24 * 60 * 60;

/** Tệp gửi kèm sendMessage: key + tên từ requestChatUpload; kích thước / thời lượng do client đo (chỉ để hiển thị). */
export const chatAttachmentInputsSchema = z
  .array(
    z.object({
      key: z.string().min(1).max(KEY_MAX),
      fileName: z.string().trim().min(1).max(500),
      width: z.number().int().min(1).max(MEDIA_DIMENSION_MAX).nullish(),
      height: z.number().int().min(1).max(MEDIA_DIMENSION_MAX).nullish(),
      durationSec: z.number().min(0).max(VIDEO_DURATION_MAX_SEC).nullish(),
    }),
  )
  .max(CHAT_MAX_ATTACHMENTS, `Tối đa ${CHAT_MAX_ATTACHMENTS} tệp mỗi tin nhắn`);

export type ChatUploadInput = z.infer<typeof chatAttachmentInputsSchema>[number];

export interface VerifiedChatFile {
  kind: ChatAttachmentKind;
  fileName: string;
  fileKey: string;
  mimeType: string;
  fileSize: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
}

async function verifyOne(channelId: string, userId: string, input: ChatUploadInput): Promise<VerifiedChatFile> {
  const fileName = displayFileName(input.fileName);
  const rule = chatFileRule(fileName);
  if (!isChatKeyOf(channelId, input.key) || !rule || fileExtension(input.key) !== chatKeyExtension(rule)) {
    throw new ActionError(INVALID_FILE);
  }
  const key = input.key;
  const head = await headObject(key);
  if (!head) throw new ActionError(MISSING_FILE);
  // Object của người khác (cùng kênh) → không gắn, KHÔNG xoá.
  if (head.Metadata?.[UPLOADER_META] !== userId) throw new ActionError(INVALID_FILE);

  const fileSize = head.ContentLength ?? 0;
  const problem = head.ContentType !== rule.mime ? "Kiểu tệp không khớp với định dạng" : chatFileProblem(fileName, fileSize);
  const mismatch = problem ?? (await sniffMismatch(rule.mime, () => readHead(key, 1024)));
  if (mismatch) {
    await deleteChatObjects([key]);
    throw new ActionError(`${fileName}: ${mismatch}`);
  }
  const media = rule.kind === "FILE" ? null : input;
  return {
    kind: rule.kind,
    fileName,
    fileKey: key,
    mimeType: rule.mime,
    fileSize,
    width: media?.width ?? null,
    height: media?.height ?? null,
    durationSec: rule.kind === "VIDEO" ? (input.durationSec ?? null) : null,
  };
}

/**
 * Kiểm mọi tệp sắp gắn vào 1 tin của `channelId` (xem đầu file). Thứ tự giữ nguyên. Ném ActionError ở tệp lỗi đầu tiên.
 */
export async function verifyChatUploads(channelId: string, userId: string, inputs: ChatUploadInput[]): Promise<VerifiedChatFile[]> {
  if (inputs.length === 0) return [];
  if (new Set(inputs.map((i) => i.key)).size !== inputs.length) throw new ActionError(INVALID_FILE);
  const taken = await db.chatAttachment.count({ where: { fileKey: { in: inputs.map((i) => i.key) } } });
  if (taken > 0) throw new ActionError(ALREADY_SENT);
  return Promise.all(inputs.map((input) => verifyOne(channelId, userId, input)));
}

/** Xoá object chat (best-effort: lỗi chỉ ghi log, không làm hỏng thao tác chính). Chỉ nhận key thư mục chat/. */
export async function deleteChatObjects(keys: readonly string[]): Promise<void> {
  const valid = keys.filter((key) => channelOfChatKey(key) !== null);
  for (let i = 0; i < valid.length; i += DELETE_CONCURRENCY) {
    await Promise.all(
      valid.slice(i, i + DELETE_CONCURRENCY).map((key) =>
        r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch((err: unknown) => {
          console.error("[chat-files] xoá object R2 thất bại:", key, err);
        }),
      ),
    );
  }
}

/**
 * Bỏ các tệp ĐÃ tải lên nhưng không gửi (huỷ / gỡ khỏi khay / gửi lỗi / rời trang). Chỉ xoá object do CHÍNH `userId`
 * tải lên (metadata uploader) và chưa gắn vào tin nào.
 */
export async function discardOwnChatUploads(userId: string, keys: readonly string[]): Promise<number> {
  const candidates = keys.filter((key) => channelOfChatKey(key) !== null);
  if (candidates.length === 0) return 0;
  const attached = await db.chatAttachment.findMany({ where: { fileKey: { in: candidates } }, select: { fileKey: true } });
  const attachedKeys = new Set(attached.map((a) => a.fileKey));
  const owned: string[] = [];
  for (const key of candidates.filter((k) => !attachedKeys.has(k))) {
    const head = await headObject(key).catch(() => null);
    if (head?.Metadata?.[UPLOADER_META] === userId) owned.push(key);
  }
  await deleteChatObjects(owned);
  return owned.length;
}

const INLINE_MIME = /^(image\/(jpeg|png|gif|webp|heic)|video\/(mp4|webm|quicktime)|application\/pdf)$/;

/** Link R2 ký ngắn hạn để xem (inline) hoặc tải (attachment) 1 tệp — người gọi đã kiểm quyền đọc kênh. */
export async function presignChatView(
  file: { fileKey: string; fileName: string; mimeType: string },
  download: boolean,
): Promise<string> {
  const inline = !download && INLINE_MIME.test(file.mimeType);
  const signingDate = new Date(Math.floor(Date.now() / VIEW_SIGN_BUCKET_MS) * VIEW_SIGN_BUCKET_MS);
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET,
    Key: file.fileKey,
    ResponseContentType: file.mimeType,
    ResponseContentDisposition: inline ? "inline" : attachmentDisposition(file.fileName, file.fileKey),
    ResponseCacheControl: "private, max-age=3600",
  });
  return getSignedUrl(presigner, command, { expiresIn: VIEW_URL_TTL_SECONDS, signingDate });
}
