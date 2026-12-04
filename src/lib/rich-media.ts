// Ảnh / video / tệp chèn vào ô soạn thảo (RichTextEditor) — dùng chung client + server, KHÔNG import thứ server-only.
//  - Chính sách URL: <img src> / <video src> chỉ nhận file trên R2 của app (`${R2_PUBLIC_URL}/…`); link dùng luật của
//    TipTap Link (http/https/mailto/tel…, chặn javascript:, data:…). Áp ở lúc parse HTML → nội dung cũ / do ai gửi thẳng
//    lên server cũng bị lọc khi hiển thị.
//  - Giới hạn dung lượng khớp route upload: ảnh ≤ 10MB; tệp khác (kể cả video) ≤ giới hạn route của thực thể (25MB,
//    goal 20MB). Route đọc trọn body vào bộ nhớ (không streaming / presigned) nên video cũng chỉ ≤ 25MB.

import { GOAL_UPLOAD_MAX_BYTES, MAX_UPLOAD_BYTES } from "@/lib/upload-guard";

const MB = 1024 * 1024;

/**
 * Thực thể nhận file chèn trong mô tả / bình luận — mỗi loại một thư mục R2 (xem lib/upload-route). "feedback" = mô tả phản hồi trên
 * bảng Feedback (OGS-8): tải được cả khi phản hồi CHƯA tạo — file thuộc người tải (feedback/<userId>/…), chỉ cần đăng nhập.
 */
export type EditorUploadKind = "workItem" | "bug" | "testCase" | "goal" | "feedback";

export interface EditorUploadTarget {
  kind: EditorUploadKind;
  /** Work item / epic: id item; subtask: id work item CHA; bug / test case / goal: id của nó; feedback: FEEDBACK_UPLOAD_DRAFT. */
  entityId: string;
}

/** Giá trị field "draft" gửi lên /api/upload-feedback (route chỉ nhận đúng giá trị này; chủ file = người đăng nhập). */
export const FEEDBACK_UPLOAD_DRAFT = "draft";
/** Ô mô tả phản hồi (nút góc màn hình, nút Add, ô sửa trên bảng Feedback) — dán / kéo thả ảnh khi đang soạn. */
export const FEEDBACK_UPLOAD_TARGET: EditorUploadTarget = { kind: "feedback", entityId: FEEDBACK_UPLOAD_DRAFT };

export const EDITOR_IMAGE_MAX_BYTES = 10 * MB;
export const EDITOR_FILE_MAX_BYTES: Readonly<Record<EditorUploadKind, number>> = {
  workItem: MAX_UPLOAD_BYTES,
  bug: MAX_UPLOAD_BYTES,
  testCase: MAX_UPLOAD_BYTES,
  goal: GOAL_UPLOAD_MAX_BYTES,
  feedback: MAX_UPLOAD_BYTES,
};

/** Câu gợi ý khi ô soạn thảo chưa gắn được thực thể (form tạo mới). */
export const UPLOAD_NEEDS_SAVE_HINT = "Lưu trước rồi mới chèn ảnh/tệp";
export const UPLOAD_UNSUPPORTED_HINT = "Ô soạn thảo này chưa hỗ trợ chèn ảnh/tệp";

/** Class đánh dấu link "chip tệp" (📎 tên · dung lượng) — class duy nhất được giữ lại trên <a> khi parse HTML. */
export const FILE_CHIP_CLASS = "rte-file";

/** Ảnh trình duyệt hiển thị được (heic/heif → chip tệp). */
const INLINE_IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif"]);
/** Video phát được bằng <video> trên mọi trình duyệt chính (mov → chip tệp). */
const INLINE_VIDEO_EXTENSIONS = new Set(["mp4", "webm"]);

export type EditorMediaType = "image" | "video" | "file";

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Cách chèn file vào nội dung: ảnh inline, video inline, còn lại là chip link. */
export function editorMediaType(fileName: string): EditorMediaType {
  const ext = extensionOf(fileName);
  if (INLINE_IMAGE_EXTENSIONS.has(ext)) return "image";
  if (INLINE_VIDEO_EXTENSIONS.has(ext)) return "video";
  return "file";
}

/** Dung lượng tối đa cho file này khi chèn vào ô soạn thảo của `kind`. */
export function editorUploadLimit(kind: EditorUploadKind, fileName: string): number {
  const fileLimit = EDITOR_FILE_MAX_BYTES[kind];
  return editorMediaType(fileName) === "image" ? Math.min(EDITOR_IMAGE_MAX_BYTES, fileLimit) : fileLimit;
}

/** Câu báo khi file vượt giới hạn, vd `"quay-man-hinh.mp4" quá lớn (tối đa 25MB)`. */
export function tooLargeMessage(fileName: string, limitBytes: number): string {
  return `"${fileName}" quá lớn (tối đa ${Math.round(limitBytes / MB)}MB)`;
}

const SIZE_FORMAT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** 1_258_291 → "1,2 MB"; 850_000 → "830,1 KB"; 512 → "512 B". */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${SIZE_FORMAT.format(bytes / 1024)} KB`;
  return `${SIZE_FORMAT.format(bytes / MB)} MB`;
}

/** Chữ của chip tệp: "📎 bao-cao.pdf · 1,2 MB". */
export function fileChipText(fileName: string, bytes: number): string {
  const size = formatFileSize(bytes);
  return size ? `📎 ${fileName} · ${size}` : `📎 ${fileName}`;
}

/** Ký tự không bao giờ hợp lệ trong URL file R2 do app tạo (key chỉ gồm [A-Za-z0-9._/-]). */
const UNSAFE_URL_CHARS = /[\s"'<>\\`]/;

/**
 * true khi `src` là file trên R2 của app: `${origin}/…` (http/https, cùng origin). Mọi thứ khác — data:, javascript:,
 * blob:, domain lạ, origin rỗng (chưa cấu hình) — đều bị từ chối.
 */
export function isAllowedMediaUrl(src: unknown, origin: string): src is string {
  if (typeof src !== "string" || !origin || UNSAFE_URL_CHARS.test(src)) return false;
  const base = `${origin.replace(/\/+$/, "")}/`;
  if (!src.startsWith(base) || src.length === base.length) return false;
  try {
    const url = new URL(src);
    return (url.protocol === "https:" || url.protocol === "http:") && url.origin === new URL(base).origin;
  } catch {
    return false;
  }
}

/** Nội dung HTML có gì để lưu không: chữ, hoặc ảnh / video (bình luận chỉ có 1 ảnh vẫn hợp lệ). */
export function hasRichContent(html: string): boolean {
  if (/<(img|video)\b/i.test(html)) return true;
  return html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;
}

/**
 * File chèn trong BÌNH LUẬN đi vào thư mục của đối tượng cha. Subtask cần id work item cha (caller tự truyền);
 * khách hàng CRM không có thư mục R2 → undefined (ô bình luận không nhận file).
 */
export function commentUploadTarget(parent: {
  workItemId?: string;
  bugId?: string;
  testCaseId?: string;
  goalId?: string;
}): EditorUploadTarget | undefined {
  if (parent.workItemId) return { kind: "workItem", entityId: parent.workItemId };
  if (parent.bugId) return { kind: "bug", entityId: parent.bugId };
  if (parent.testCaseId) return { kind: "testCase", entityId: parent.testCaseId };
  if (parent.goalId) return { kind: "goal", entityId: parent.goalId };
  return undefined;
}
