// Video bằng chứng của bot (Tester / UI-UX / Dev quay lại các bước kiểm) tải THẲNG lên R2 bằng presigned PUT — không đi qua body
// multipart của Next (giới hạn 25 MB, đọc trọn vào RAM). Luật thuần (có test) cho 2 route agent:
//   POST /api/agent/v1/tasks/<mã>/attachments/video-upload   { fileName, fileSize, mimeType } → vé PUT ký sẵn (1 key, ngắn hạn,
//        ký kèm Content-Type / Content-Length / Content-Disposition / người tải)
//   POST /api/agent/v1/tasks/<mã>/attachments/video-complete { key, fileName } → HEAD + đọc 1 KB đầu kiểm lại rồi mới ghi Attachment
// Server: lib/agent/video-upload.ts.

/** Trần an toàn 1 video (500 MB). Bot tự đặt trần nhỏ hơn được (EVIDENCE_VIDEO_MAX_MB của bộ chạy). */
export const AGENT_VIDEO_MAX_BYTES = 500 * 1024 * 1024;
/** Vé PUT có hiệu lực 5 phút (R2 kiểm hạn lúc NHẬN request — upload dài bắt đầu trước hạn vẫn xong; bot thử lại sau hạn thì xin vé mới). */
export const VIDEO_UPLOAD_URL_TTL_SECONDS = 5 * 60;
/** Chỉ webm (Playwright) + mp4 (screenrecord của máy ảo Android) — đều phát được bằng <video>. */
export const AGENT_VIDEO_TYPES: Readonly<Record<string, string>> = { webm: "video/webm", mp4: "video/mp4" };

const NAME_MAX = 200;
const KEY_MAX = 500;
/** `<ms>-<32 hex>-<tên an toàn>.<webm|mp4>` sau tiền tố `tasks/<workItemId>-`. */
const KEY_TAIL_RE = /^\d{13}-[0-9a-f]{32}-[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}\.(webm|mp4)$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

const fail = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Tên hiển thị: bỏ đường dẫn + ký tự điều khiển, cắt dài. */
function cleanName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? "";
  return base.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(-NAME_MAX);
}

export interface VideoUploadRequest {
  fileName: string;
  ext: string;
  mimeType: string;
  fileSize: number;
}

/** Body xin vé PUT → giá trị đã kiểm (đuôi khớp mime, 1 ≤ dung lượng ≤ trần). THUẦN. */
export function parseVideoUploadRequest(body: unknown): Parsed<VideoUploadRequest> {
  const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!obj || typeof obj.fileName !== "string" || typeof obj.mimeType !== "string") return fail(400, "Thiếu fileName / mimeType");
  const fileName = cleanName(obj.fileName);
  const ext = extensionOf(fileName);
  const mimeType = AGENT_VIDEO_TYPES[ext];
  if (!fileName || !mimeType || obj.mimeType !== mimeType) return fail(415, "Chỉ nhận video .webm (video/webm) hoặc .mp4 (video/mp4), đuôi khớp loại");
  const size = obj.fileSize;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0) return fail(400, "fileSize phải là số byte nguyên > 0");
  if (size > AGENT_VIDEO_MAX_BYTES) return fail(413, `Video quá lớn (tối đa ${AGENT_VIDEO_MAX_BYTES / 1024 / 1024} MB)`);
  return { ok: true, value: { fileName, ext, mimeType, fileSize: size } };
}

/** Body báo đã tải xong. THUẦN. */
export function parseVideoCompleteRequest(body: unknown): Parsed<{ key: string; fileName: string }> {
  const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!obj || typeof obj.key !== "string" || typeof obj.fileName !== "string" || !obj.key || obj.key.length > KEY_MAX) return fail(400, "Thiếu key / fileName");
  return { ok: true, value: { key: obj.key, fileName: obj.fileName } };
}

/** Key R2 của 1 video: cùng thư mục đính kèm việc (`tasks/<workItemId>-…` — lib/upload-route), thêm 128 bit ngẫu nhiên. THUẦN. */
export function videoObjectKey(workItemId: string, nowMs: number, randomHex: string, safeName: string): string {
  return `tasks/${workItemId}-${nowMs}-${randomHex}-${safeName}`;
}

/** Đuôi video nếu `key` đúng dạng videoObjectKey của ĐÚNG việc này, ngược lại null. THUẦN. */
export function videoKeyExt(workItemId: string, key: unknown): string | null {
  if (typeof key !== "string" || key.length > KEY_MAX) return null;
  const prefix = `tasks/${workItemId}-`;
  if (!key.startsWith(prefix)) return null;
  const tail = key.slice(prefix.length);
  if (tail.includes("..")) return null;
  return KEY_TAIL_RE.exec(tail)?.[1] ?? null;
}

const ascii = (head: Uint8Array, from: number, to: number) => String.fromCharCode(...head.subarray(from, Math.min(to, head.length)));

/** Chữ ký nội dung: webm = EBML (1A 45 DF A3) + DocType "webm" trong 64 byte đầu; mp4 = "ftyp" ở byte 4. THUẦN. */
export function videoSignatureOk(mimeType: string, head: Uint8Array): boolean {
  if (mimeType === "video/webm") return head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3 && ascii(head, 4, 64).includes("webm");
  if (mimeType === "video/mp4") return ascii(head, 4, 8) === "ftyp";
  return false;
}

export interface HeadInfo {
  contentType: string | undefined;
  contentLength: number | undefined;
  /** x-amz-meta-uploader của object. */
  uploader: string | undefined;
}

/** Object trên R2 có đúng như vé đã cấp không (người tải, loại, dung lượng). null = đúng. THUẦN. */
export function headProblem(head: HeadInfo, want: { mimeType: string; userId: string; maxBytes: number }): string | null {
  if (head.uploader !== want.userId) return "Video không phải do bot này tải lên (sai người tải)";
  if (head.contentType !== want.mimeType) return "Video sai loại so với đuôi file";
  const size = head.contentLength ?? 0;
  if (size <= 0) return "Video rỗng";
  if (size > want.maxBytes) return `Video quá lớn (tối đa ${Math.round(want.maxBytes / 1024 / 1024)} MB)`;
  return null;
}
