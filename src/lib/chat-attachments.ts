// File đính kèm tin nhắn chat — luật DÙNG CHUNG client + server (không import gì của server).
//
// Luồng (chi tiết server: lib/chat-attachments-server.ts):
//   1. client chọn / kéo thả / dán tệp → kiểm sơ bộ ở đây (dung lượng, tối đa 10 tệp / tin — không chặn đuôi nào)
//   2. requestChatUpload (server action) → presigned PUT ngắn hạn cho key `chat/<channelId>/<ms>-<32 hex ngẫu nhiên>-<tên>`
//   3. trình duyệt PUT thẳng lên R2 (có tiến độ) — video 100MB không đi qua bộ nhớ của Next
//   4. sendMessage HEAD lại từng object (đúng kênh, đúng người tải, đúng kiểu + dung lượng, magic bytes) rồi mới gắn
//   5. xem / tải: /api/chat/attachments/<id> (kiểm quyền đọc kênh → chuyển hướng tới link R2 ký ngắn hạn). Không có URL
//      công khai nào của tệp chat được lưu hay gửi xuống client.

export type ChatAttachmentKind = "IMAGE" | "VIDEO" | "FILE";

/** Số tệp tối đa trong 1 tin nhắn. */
export const CHAT_MAX_ATTACHMENTS = 10;

const MB = 1024 * 1024;
/** Dung lượng tối đa theo loại. */
export const CHAT_KIND_MAX_BYTES: Readonly<Record<ChatAttachmentKind, number>> = {
  IMAGE: 10 * MB,
  VIDEO: 100 * MB,
  FILE: 25 * MB,
};

export const CHAT_KIND_LABEL: Readonly<Record<ChatAttachmentKind, string>> = { IMAGE: "Ảnh", VIDEO: "Video", FILE: "Tệp" };

export interface ChatFileRule {
  ext: string;
  mime: string;
  kind: ChatAttachmentKind;
}

/** Đuôi đã biết → Content-Type (server ép đúng kiểu này khi ký URL, không tin file.type của trình duyệt; kiểm đầu tệp). */
const TYPES: Readonly<Record<string, Omit<ChatFileRule, "ext">>> = {
  jpg: { mime: "image/jpeg", kind: "IMAGE" },
  jpeg: { mime: "image/jpeg", kind: "IMAGE" },
  png: { mime: "image/png", kind: "IMAGE" },
  webp: { mime: "image/webp", kind: "IMAGE" },
  gif: { mime: "image/gif", kind: "IMAGE" },
  heic: { mime: "image/heic", kind: "IMAGE" },
  mp4: { mime: "video/mp4", kind: "VIDEO" },
  webm: { mime: "video/webm", kind: "VIDEO" },
  mov: { mime: "video/quicktime", kind: "VIDEO" },
  pdf: { mime: "application/pdf", kind: "FILE" },
  doc: { mime: "application/msword", kind: "FILE" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "FILE" },
  xls: { mime: "application/vnd.ms-excel", kind: "FILE" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "FILE" },
  ppt: { mime: "application/vnd.ms-powerpoint", kind: "FILE" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "FILE" },
  odt: { mime: "application/vnd.oasis.opendocument.text", kind: "FILE" },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", kind: "FILE" },
  odp: { mime: "application/vnd.oasis.opendocument.presentation", kind: "FILE" },
  txt: { mime: "text/plain", kind: "FILE" },
  csv: { mime: "text/csv", kind: "FILE" },
  zip: { mime: "application/zip", kind: "FILE" },
};

// EXC-1973 (binh.lt 30/11/2026): nhận MỌI đuôi, không chặn tệp nào (kể cả .exe, .js…). An toàn dựa vào việc đuôi lạ
// luôn tải về, không mở trong trình duyệt (xem CHAT_GENERIC_MIME). Chưa có quét virus.

/**
 * Kiểu lưu cho đuôi lạ (html, svg, rar, không đuôi…): nhị phân chung + luôn tải về (Content-Disposition: attachment),
 * không mở trong trình duyệt → .html / .svg không chạy được mã trên trang. Không kiểm đầu tệp (không có chữ ký chung).
 */
export const CHAT_GENERIC_MIME = "application/octet-stream";
/** Đuôi trong key R2 khi đuôi thật không an toàn cho key (không đuôi, có dấu, quá dài). */
const KEY_FALLBACK_EXT = "bin";
const KEY_EXT_RE = /^[a-z0-9]{1,10}$/;

/** Đuôi file (chữ thường, không dấu chấm) hoặc "". */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Luật cho tên file theo đuôi: đuôi đã biết theo bảng, đuôi lạ (kể cả không đuôi) → "Tệp" nhị phân chung. */
export function chatFileRule(fileName: string): ChatFileRule {
  const ext = fileExtension(fileName);
  const rule = TYPES[ext];
  return rule ? { ext, ...rule } : { ext, mime: CHAT_GENERIC_MIME, kind: "FILE" };
}

/** Đuôi dùng trong key R2 (chỉ [a-z0-9], ≤ 10 ký tự) — server sinh key và kiểm lại key theo đúng đuôi này. */
export function chatKeyExtension(rule: ChatFileRule): string {
  return KEY_EXT_RE.test(rule.ext) ? rule.ext : KEY_FALLBACK_EXT;
}

/** "850 KB", "12,4 MB". */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0).replace(".", ",")} MB`;
}

/** Câu báo lỗi nếu tệp không gửi được (rỗng / quá dung lượng), null nếu hợp lệ. Server kiểm lại y hệt. */
export function chatFileProblem(fileName: string, fileSize: number): string | null {
  const rule = chatFileRule(fileName);
  if (fileSize <= 0) return "Tệp rỗng";
  const max = CHAT_KIND_MAX_BYTES[rule.kind];
  if (fileSize > max) return `${CHAT_KIND_LABEL[rule.kind]} quá lớn (tối đa ${Math.round(max / MB)}MB)`;
  return null;
}

/** Tệp đính kèm như client nhận (không lộ key / URL R2 — xem / tải qua chatAttachmentUrl). */
export interface ChatAttachmentView {
  id: string;
  kind: ChatAttachmentKind;
  fileName: string;
  mimeType: string;
  fileSize: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  /** Chỉ phía client: object URL xem trước (tin đang gửi / vừa gửi từ tab này). */
  previewUrl?: string;
}

/** Prisma select cho ChatAttachmentView (dùng ở action, SSE hydrate). */
export const CHAT_ATTACHMENT_SELECT = {
  id: true,
  kind: true,
  fileName: true,
  mimeType: true,
  fileSize: true,
  width: true,
  height: true,
  durationSec: true,
} as const;

/** Thứ tự hiển thị = thứ tự gửi (sendMessage đặt createdAt tăng dần theo vị trí). */
export const CHAT_ATTACHMENT_ORDER = { createdAt: "asc" } as const;

/** Route xem (inline) / tải (`download`) — kiểm quyền đọc kênh mỗi lần. */
export function chatAttachmentUrl(id: string, download = false): string {
  return `/api/chat/attachments/${encodeURIComponent(id)}${download ? "?download=1" : ""}`;
}

/**
 * Dấu nhận diện 1 tin để khớp bản gửi lạc quan với tin server đẩy về (echo / catch-up): nội dung + thread + danh
 * sách tệp (tên đã chuẩn hoá bởi server + dung lượng). Tin chỉ có tệp (nội dung rỗng) vẫn phân biệt được.
 */
export function chatMessageSignature(m: {
  content: string;
  parentId: string | null;
  attachments?: readonly Pick<ChatAttachmentView, "fileName" | "fileSize">[];
}): string {
  return JSON.stringify([m.content, m.parentId, (m.attachments ?? []).map((a) => [a.fileName, a.fileSize])]);
}

/** Giữ object URL xem trước của bản lạc quan khi thay bằng tệp thật (cùng thứ tự gửi) — ảnh không nháy lại. */
export function carryPreviews(real: ChatAttachmentView[], temp: readonly ChatAttachmentView[] | undefined): ChatAttachmentView[] {
  if (!temp?.length || temp.length !== real.length) return real;
  return real.map((a, i) => {
    const local = temp[i];
    return local.previewUrl && local.fileName === a.fileName ? { ...a, previewUrl: local.previewUrl } : a;
  });
}
