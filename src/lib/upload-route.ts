import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";
import { ActionError } from "@/lib/action-error";
import { getActiveRouteSession, type AuthSession } from "@/lib/require-auth";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-guard";

// Upload file lên R2 cho route handler (/api/upload*). Server-only, KHÔNG "use server".
// Mỗi upload phải gắn với 1 thực thể người gọi được SỬA (work item / bug / test case / goal):
//  1. getActiveRouteSession (user còn tồn tại, chưa bị khoá) → 401
//  2. rate limit theo user → 429
//  3. đọc body có giới hạn byte (không tin Content-Length) → 413
//  4. id thực thể trong form + kiểm quyền (authorize) → 400 / 403
//  5. đuôi file thuộc allow-list; Content-Type lấy theo đuôi (không tin file.type của client); file ảnh / PDF hiển thị
//     inline phải có đúng magic bytes → 415
//  6. key R2 mang id thực thể: `<thư mục>/<entityId>-<ms>-<tên>` → action gắn file chỉ nhận URL đúng tiền tố đó
//     (uploadedFileKey). Goal giữ dạng `goals/<goalId>/<ms>-<tên>` (lib/goal-files).
//  7. (tuỳ chọn) afterUpload: lưu DB sau khi PutObject thành công; lỗi → xoá object vừa tải.
//
// Bố cục thư mục trên bucket R2 — MỖI LOẠI FILE MỘT THƯ MỤC:
//   | Thư mục        | Loại                        | Route                  | Key                                   |
//   |----------------|-----------------------------|------------------------|---------------------------------------|
//   | tasks/         | đính kèm work item          | /api/upload-work-item  | tasks/<workItemId>-<ms>-<tên>         |
//   | bugs/          | đính kèm bug                | /api/upload            | bugs/<bugId>-<ms>-<tên>               |
//   | attachments/   | đính kèm bug CŨ (trước đổi) | — (chỉ đọc / xoá)      | attachments/<bugId>-<ms>-<tên>        |
//   | test-cases/    | file test case              | /api/upload-testcase   | test-cases/<testCaseId>-<ms>-<tên>    |
//   | projects/      | File plan (.xlsx) của dự án | /api/upload-project-plan-file, /api/import-project-plan-link (Google Sheets) | projects/<projectId>-<ms>-<tên> |
//   | goals/         | file goal                   | /api/upload-goal       | goals/<goalId>/<ms>-<tên>             |
//   | avatars/       | ảnh đại diện user           | /api/upload-avatar     | avatars/<userId>-<ms>.webp (lib/avatar-storage) |
//   | app-logo/      | logo ứng dụng (Cài đặt giao diện, admin) | /api/upload-app-logo | app-logo/<ms>.<png|svg> (lib/app-logo-upload) |
//   | products/      | ảnh / video hàng hoá        | /api/upload-sku-media  | products/<skuId>-<ms>-<tên> (lib/sku-media) |
//   | products/      | ảnh / video trong mô tả hàng hoá | /api/upload-sku-content | products/<skuId>-<ms>-<tên> (không ghi sku_media) |
//   | club-logos/    | logo club đối tác (retail)  | /api/upload-retail-club-logo | club-logos/<clubId>-<ms>.<png|jpg|webp> (lib/retail/club-logo) |
//   | feedback/      | ảnh / tệp trong mô tả phản hồi (bảng Feedback, kể cả lúc chưa tạo) | /api/upload-feedback | feedback/<userId>/<ms>-<tên> |
//   | daily-reports/ | đính kèm báo cáo ngày       | /api/upload-daily      | daily-reports/<userId>/<yyyy-mm-dd>/<ms>-<tên> (lib/work-week/report-rules) |
//   | agent-memory/  | ảnh / tệp của kiến thức agent | tab Training (actions/agent-training) | agent-memory/<memoryId>-<ms>-<tên> |
//   | hr-contracts/  | file hợp đồng NV (nhạy cảm) | /api/upload-hr-contract | hr-contracts/<contractId>/<ms>-<32 hex>-<tên> (lib/hr/contract-files; xem qua /api/hr/contracts/<id>/file) |
//   | company-hub/   | file đính kèm Company Hub (OGS-99) | /api/upload-company-hub | company-hub/<userId>/<ms>-<32 hex>-<tên> (lib/company-hub/hub-files; xem qua /api/company-hub/files/<id>) |
//   | quotes/        | file báo giá + bằng chứng khách xác nhận (OGS-176) | /api/upload-quote | quotes/<brandId>-<ms>-<tên> (lib/quotes/quote-model cleanQuoteFileUrl) |
//   | brand-briefs/  | logo nhãn của Theme theo Brand — Brief đề xuất (OGS-199) | /api/upload-brand-brief-logo | brand-briefs/<brandId>-<ms>-<tên> (lib/crm/brand-brief-server logoAllowedFor) |
//   | brand-logos/   | logo nhãn ở màn Tạo Nhãn hàng (OGS-247 — nhãn chưa có id) | /api/upload-brand-logo | brand-logos/<customerId>-<ms>-<tên> (lib/crm/clients-create-model cleanBrandLogoUrl) |
//   | annexes/       | file phụ lục V6.3 (bản cuối + hai bên ký — OGS-177) | /api/upload-annex | annexes/<annexId>-<ms>-<tên> (lib/annexes/annex-model cleanSignFileUrl) |
//   | contracts-signed/ | file hợp đồng hai bên ký (OGS-177) | /api/upload-contract-signed | contracts-signed/<contractId>-<ms>-<tên> |
//   | chat/          | ảnh / video / tệp trong chat | presigned PUT (actions/chat-attachments) | chat/<channelId>/<ms>-<32 hex ngẫu nhiên>-<tên> (lib/chat-attachments-server; xem qua presigned GET, không URL công khai) |

/** Số upload tối đa / user / phút (riêng với rateLimitApi chung). */
const UPLOAD_RATE_LIMIT = 30;
const UPLOAD_RATE_WINDOW_SECONDS = 60;
/** Phần multipart ngoài file (boundary, header từng part, các field nhỏ). */
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;
const DISPLAY_NAME_MAX = 200;
const KEY_NAME_BASE_MAX = 100;
const EXTENSION_MAX = 10;
/** Số byte đầu file đủ để kiểm magic bytes (PDF cho phép header nằm trong 1024 byte đầu). */
const SNIFF_BYTES = 1024;

export type UploadKind = "workItem" | "bug" | "testCase" | "project";

/** Thư mục cho file MỚI của từng loại. */
const KEY_FOLDER: Record<UploadKind, string> = { workItem: "tasks", bug: "bugs", testCase: "test-cases", project: "projects" };
/** Thư mục cũ — file đã tải trước khi đổi thư mục vẫn gắn / xoá được (bug từng nằm ở "attachments/"). */
const LEGACY_KEY_FOLDERS: Readonly<Partial<Record<UploadKind, readonly string[]>>> = { bug: ["attachments"] };

/** Tiền tố key R2 của file upload MỚI cho thực thể này, vd "tasks/<workItemId>-". */
export function uploadKeyPrefix(kind: UploadKind, entityId: string): string {
  return `${KEY_FOLDER[kind]}/${entityId}-`;
}

/**
 * Key R2 nếu `fileUrl` là file do /api/upload* tạo cho ĐÚNG thực thể này (`${R2_PUBLIC_URL}/<tiền tố><ms>-<tên>`),
 * ngược lại null. Action gắn file (addWorkItemAttachment, addAttachment, attachFileToTestCase) phải từ chối khi null,
 * và dùng key trả về (không phải key client gửi) khi cần xoá object.
 */
export function uploadedFileKey(kind: UploadKind, entityId: string, fileUrl: unknown): string | null {
  if (typeof fileUrl !== "string") return null;
  const base = `${R2_PUBLIC_URL}/`;
  if (!fileUrl.startsWith(base)) return null;
  const key = fileUrl.slice(base.length);
  for (const folder of [KEY_FOLDER[kind], ...(LEGACY_KEY_FOLDERS[kind] ?? [])]) {
    const prefix = `${folder}/${entityId}-`;
    if (key.startsWith(prefix) && /^\d+-[A-Za-z0-9._-]+$/.test(key.slice(prefix.length))) return key;
  }
  return null;
}

// ---------- Allow-list ----------

const IMAGE_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
} as const;

const DOCUMENT_TYPES = {
  pdf: "application/pdf",
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  json: "application/json",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
} as const;

const ARCHIVE_TYPES = {
  zip: "application/zip",
  "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar",
  gz: "application/gzip",
} as const;

const VIDEO_TYPES = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" } as const;

/** Đính kèm chung (work item, bug, goal): ảnh, tài liệu văn phòng / văn bản, file nén, video quay màn hình. */
export const ATTACHMENT_TYPES: Readonly<Record<string, string>> = { ...IMAGE_TYPES, ...DOCUMENT_TYPES, ...ARCHIVE_TYPES, ...VIDEO_TYPES };
/** Ảnh / clip của bài Facebook (trang Marketing của dự án) — 1 ảnh hoặc 1 clip / bài. */
export const MARKETING_MEDIA_TYPES: Readonly<Record<string, string>> = { ...IMAGE_TYPES, ...VIDEO_TYPES };

/** File của test case: bảng tính (import / editor) + tài liệu, ảnh minh hoạ. */
export const TEST_CASE_TYPES: Readonly<Record<string, string>> = {
  xlsx: DOCUMENT_TYPES.xlsx,
  xls: DOCUMENT_TYPES.xls,
  csv: DOCUMENT_TYPES.csv,
  pdf: DOCUMENT_TYPES.pdf,
  txt: DOCUMENT_TYPES.txt,
  doc: DOCUMENT_TYPES.doc,
  docx: DOCUMENT_TYPES.docx,
  png: IMAGE_TYPES.png,
  jpg: IMAGE_TYPES.jpg,
  jpeg: IMAGE_TYPES.jpeg,
  gif: IMAGE_TYPES.gif,
  webp: IMAGE_TYPES.webp,
};

/** Đính kèm báo cáo ngày (Calendar → Daily Report): ảnh + tài liệu văn phòng thường gặp + zip. */
export const DAILY_REPORT_TYPES: Readonly<Record<string, string>> = {
  png: IMAGE_TYPES.png,
  jpg: IMAGE_TYPES.jpg,
  jpeg: IMAGE_TYPES.jpeg,
  webp: IMAGE_TYPES.webp,
  gif: IMAGE_TYPES.gif,
  pdf: DOCUMENT_TYPES.pdf,
  doc: DOCUMENT_TYPES.doc,
  docx: DOCUMENT_TYPES.docx,
  xls: DOCUMENT_TYPES.xls,
  xlsx: DOCUMENT_TYPES.xlsx,
  ppt: DOCUMENT_TYPES.ppt,
  pptx: DOCUMENT_TYPES.pptx,
  txt: DOCUMENT_TYPES.txt,
  csv: DOCUMENT_TYPES.csv,
  zip: ARCHIVE_TYPES.zip,
};

/** Content-Type được phép theo đuôi của `fileName` (null = không thuộc allow-list) — không tin mimeType client gửi. */
export function allowedMimeType(fileName: string, allowedTypes: Readonly<Partial<Record<string, string>>>): string | null {
  return allowedTypes[extensionOf(fileName)] ?? null;
}

/** Kiểu trình duyệt hiển thị inline (Content-Disposition: inline) → phải đúng magic bytes, còn lại buộc tải về. */
const INLINE_SIGNATURES: Readonly<Partial<Record<string, (head: Uint8Array) => boolean>>> = {
  "image/png": (h) => startsWith(h, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/jpeg": (h) => startsWith(h, [0xff, 0xd8, 0xff]),
  "image/gif": (h) => ascii(h, 0, 6) === "GIF87a" || ascii(h, 0, 6) === "GIF89a",
  "image/webp": (h) => ascii(h, 0, 4) === "RIFF" && ascii(h, 8, 12) === "WEBP",
  "image/avif": (h) => ascii(h, 4, 8) === "ftyp" && /avi[fs]/.test(ascii(h, 8, 32)),
  "application/pdf": (h) => ascii(h, 0, SNIFF_BYTES).includes("%PDF-"),
};

/** Video phát inline (thẻ <video>) — chỉ route nào bật `inlineVideo` mới dùng (đính kèm cũ vẫn buộc tải về). */
const VIDEO_SIGNATURES: Readonly<Partial<Record<string, (head: Uint8Array) => boolean>>> = {
  "video/mp4": (h) => ascii(h, 4, 8) === "ftyp",
  "video/quicktime": (h) => ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(ascii(h, 4, 8)),
  "video/webm": (h) => startsWith(h, [0x1a, 0x45, 0xdf, 0xa3]),
};

function startsWith(head: Uint8Array, bytes: number[]): boolean {
  return bytes.every((b, i) => head[i] === b);
}

function ascii(head: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...head.subarray(from, Math.min(to, head.length)));
}

// ---------- Tên file ----------

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return ext.length <= EXTENSION_MAX ? ext : "";
}

/** Tên hiển thị: giữ tiếng Việt, bỏ đường dẫn + ký tự điều khiển; tên quá dài thì cắt phần thân, giữ đuôi file. */
export function displayFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "file";
  const cleaned = base.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").trim() || "file";
  if (cleaned.length <= DISPLAY_NAME_MAX) return cleaned;
  const ext = extensionOf(cleaned);
  const tail = ext ? `.${ext}` : "";
  return cleaned.slice(0, DISPLAY_NAME_MAX - tail.length) + tail;
}

/** Tên an toàn cho key R2 / header: ASCII [A-Za-z0-9._-], giữ đuôi file. */
export function keySafeFileName(display: string, ext: string): string {
  const stem = display.slice(0, display.length - ext.length - 1);
  const ascii = stem
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  return `${(ascii || "file").slice(0, KEY_NAME_BASE_MAX)}.${ext}`;
}

/** RFC 5987 (filename*): encodeURIComponent còn để lọt ' ( ) * — mã hoá nốt. */
export function rfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

// ---------- Route ----------

const json = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Đọc body tối đa `limit` byte (không tin Content-Length: body chunked vẫn bị chặn). Vượt → null. */
async function readBodyLimited(req: NextRequest, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export interface UploadRouteSpec {
  /** Tên field (form) chứa id thực thể, vd "workItemId". */
  entityField: string;
  /** Id thực thể đã biết từ đường dẫn (vd route agent /tasks/<MÃ>/attachments) — có thì không đọc field trong form. */
  entityId?: string;
  /** Kiểm quyền người gọi trên thực thể; trả id đã kiểm. Ném ActionError khi không được phép (→ 403). */
  authorize: (session: AuthSession, entityId: string) => Promise<string>;
  /** Key R2 cho file (đã có id thực thể đã kiểm + tên an toàn). */
  objectKey: (entityId: string, safeName: string) => string;
  /** Đuôi file → Content-Type được phép. */
  allowedTypes: Readonly<Partial<Record<string, string>>>;
  maxBytes?: number;
  /** Content-Type client gửi phải nằm trong danh sách này (rỗng / application/octet-stream được bỏ qua — đuôi file + đọc nội dung vẫn kiểm). */
  clientMimeTypes?: readonly string[];
  /** Kiểm / đọc nội dung file TRƯỚC khi lưu R2; ném ActionError → 400 với câu của nó (file hỏng, sai cấu trúc…). */
  validateFile?: (buffer: Buffer, entityId: string) => void;
  /** Video (mp4 / mov / webm) đúng magic bytes được phát inline thay vì buộc tải về. */
  inlineVideo?: boolean;
  /**
   * Chạy sau khi lưu R2 thành công (vd ghi URL vào DB). Ném lỗi → object vừa tải bị xoá; ActionError → 403 với câu
   * của nó, lỗi khác → 500.
   */
  afterUpload?: (session: AuthSession, entityId: string, result: UploadResult) => Promise<void>;
}

export interface UploadResult {
  fileUrl: string;
  key: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

/** Xử lý trọn 1 request upload theo `spec` (xem đầu file). */
export async function handleUpload(req: NextRequest, spec: UploadRouteSpec): Promise<NextResponse> {
  const session = await getActiveRouteSession(req);
  if (!session) return json("Unauthorized", 401);

  const { success } = await rateLimit(`ratelimit:upload:${session.user.id}`, UPLOAD_RATE_LIMIT, UPLOAD_RATE_WINDOW_SECONDS);
  if (!success) return json("Bạn tải file lên quá nhanh, vui lòng thử lại sau", 429);

  const maxBytes = spec.maxBytes ?? MAX_UPLOAD_BYTES;
  const maxMb = Math.round(maxBytes / (1024 * 1024));
  const bodyLimit = maxBytes + MULTIPART_OVERHEAD_BYTES;
  if (Number(req.headers.get("content-length") ?? 0) > bodyLimit) return json(`File quá lớn (tối đa ${maxMb}MB)`, 413);
  const body = await readBodyLimited(req, bodyLimit);
  if (!body) return json(`File quá lớn (tối đa ${maxMb}MB)`, 413);
  const formData = await new Response(body, { headers: { "content-type": req.headers.get("content-type") ?? "" } })
    .formData()
    .catch(() => null);
  if (!formData) return json("Dữ liệu upload không hợp lệ", 400);

  const rawEntityId = spec.entityId ?? formData.get(spec.entityField);
  if (typeof rawEntityId !== "string" || !rawEntityId) return json(`Thiếu ${spec.entityField}`, 400);
  let entityId: string;
  try {
    entityId = await spec.authorize(session, rawEntityId);
  } catch (err) {
    if (err instanceof ActionError) return json(err.message, 403);
    throw err;
  }

  const file = formData.get("file");
  if (!(file instanceof File)) return json("No file provided", 400);
  if (file.size === 0) return json("File rỗng", 400);
  if (file.size > maxBytes) return json(`File quá lớn (tối đa ${maxMb}MB)`, 413);

  const fileName = displayFileName(file.name);
  const ext = extensionOf(fileName);
  const mimeType = spec.allowedTypes[ext];
  if (!mimeType) return json(`Không hỗ trợ loại file này (.${ext || "?"})`, 415);
  if (spec.clientMimeTypes && file.type && file.type !== "application/octet-stream" && !spec.clientMimeTypes.includes(file.type)) {
    return json(`Loại file không đúng (${file.type})`, 415);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const signature = INLINE_SIGNATURES[mimeType] ?? (spec.inlineVideo ? VIDEO_SIGNATURES[mimeType] : undefined);
  if (signature && !signature(buffer.subarray(0, SNIFF_BYTES))) return json("Nội dung file không khớp với định dạng", 415);

  if (spec.validateFile) {
    try {
      spec.validateFile(buffer, entityId);
    } catch (err) {
      if (err instanceof ActionError) return json(err.message, 400);
      throw err;
    }
  }

  const safeName = keySafeFileName(fileName, ext);
  const key = spec.objectKey(entityId, safeName);
  try {
    await r2.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        // Chỉ ảnh / PDF đã kiểm magic bytes hiển thị inline; còn lại buộc tải về (chặn stored XSS qua HTML / SVG…).
        ContentDisposition: signature
          ? "inline"
          : `attachment; filename="${safeName}"; filename*=UTF-8''${rfc5987(fileName)}`,
      }),
    );
  } catch (err) {
    console.error("[upload] R2 PutObject thất bại:", key, err);
    return json("Không lưu được file lên kho lưu trữ, vui lòng thử lại sau", 502);
  }

  const result: UploadResult = { fileUrl: `${R2_PUBLIC_URL}/${key}`, key, fileName, fileSize: file.size, mimeType };
  if (spec.afterUpload) {
    try {
      await spec.afterUpload(session, entityId, result);
    } catch (err) {
      await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => {});
      if (err instanceof ActionError) return json(err.message, 403);
      console.error("[upload] lưu sau upload thất bại:", key, err);
      return json("Không lưu được file, vui lòng thử lại", 500);
    }
  }
  return NextResponse.json(result);
}

/** objectKey chuẩn cho work item / bug / test case: `<thư mục>/<entityId>-<ms>-<tên>`. */
export function entityObjectKey(kind: UploadKind): UploadRouteSpec["objectKey"] {
  return (entityId, safeName) => `${uploadKeyPrefix(kind, entityId)}${Date.now()}-${safeName}`;
}
