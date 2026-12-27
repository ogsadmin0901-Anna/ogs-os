// Chuẩn bị file chèn vào ô soạn thảo (RichTextEditor) trước khi tải lên — OGS-296. THUẦN (không DOM, không next-intl), dùng chung
// client + test: editor-upload-model.test.ts. Phần chạy trên trình duyệt (đổi HEIC bằng canvas) ở components/rich-text/heic-to-jpeg.ts,
// được truyền vào prepareEditorFile.
//  1. Tên không đuôi (Android có lúc đưa ảnh tên "1000012345") → thêm đuôi theo MIME, vì server nhận loại file theo đuôi.
//  2. HEIC / HEIF → đổi sang JPEG ngay trên máy; không đổi được → giữ file gốc (thành chip 📎) và báo người dùng.
//  3. Chặn sớm sai loại (theo allow-list của route) / quá dung lượng (ảnh 10MB, tệp theo route) — không gửi file chắc chắn bị từ chối.

import { editorMediaType, editorUploadLimit, type EditorUploadKind } from "@/lib/rich-media";
import { ATTACHMENT_TYPES, TEST_CASE_TYPES } from "@/lib/upload-types";

const MB = 1024 * 1024;

/** Allow-list đuôi file của route nhận file chèn cho từng loại thực thể (khớp src/app/api/upload*). */
export const EDITOR_ALLOWED_TYPES: Readonly<Record<EditorUploadKind, Readonly<Record<string, string>>>> = {
  workItem: ATTACHMENT_TYPES,
  bug: ATTACHMENT_TYPES,
  testCase: TEST_CASE_TYPES,
  goal: ATTACHMENT_TYPES,
  feedback: ATTACHMENT_TYPES,
};

/** Đuôi theo MIME cho file không có đuôi được nhận (chỉ các loại ảnh / video thường gặp từ thư viện ảnh điện thoại). */
const MIME_EXTENSION: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/heic-sequence": "heic",
  "image/heif-sequence": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

/** Kích thước canvas tối đa an toàn trên Safari iPhone (16.777.216 điểm ảnh) — vượt thì canvas trắng. */
export const MAX_CANVAS_PIXELS = 16_777_216;

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function isKnownExtension(ext: string): boolean {
  return Object.hasOwn(ATTACHMENT_TYPES, ext) || Object.hasOwn(TEST_CASE_TYPES, ext);
}

/**
 * Tên file có đuôi mà server nhận được. Đuôi đã đúng loại → giữ nguyên; không có đuôi (hoặc đuôi lạ) mà MIME là ảnh / video quen
 * → thêm đuôi theo MIME ("1000012345" + image/jpeg → "1000012345.jpg"). Còn lại giữ nguyên để server / bước kiểm báo "sai loại".
 */
export function nameWithExtension(name: string, mimeType: string): string {
  const ext = fileExtension(name);
  if (ext && isKnownExtension(ext)) return name;
  const fromMime = MIME_EXTENSION[mimeType.trim().toLowerCase()];
  if (!fromMime) return name;
  const base = name.replace(/\.+$/, "").trim() || "image";
  return `${base}.${fromMime}`;
}

/** Ảnh HEIC / HEIF (ảnh mặc định của iPhone) — theo đuôi hoặc MIME. */
export function isHeicFile(file: { name: string; type: string }): boolean {
  const ext = fileExtension(file.name);
  if (ext === "heic" || ext === "heif") return true;
  return /^image\/hei[cf](-sequence)?$/i.test(file.type.trim());
}

/** "IMG_0001.HEIC" → "IMG_0001.jpg"; tên không đuôi → thêm ".jpg". */
export function jpegNameFor(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = (dot > 0 ? name.slice(0, dot) : name).trim() || "image";
  return `${base}.jpg`;
}

/** Kích thước vẽ lên canvas: giữ nguyên nếu ≤ maxPixels, ngược lại thu vừa đủ (giữ tỉ lệ) để canvas không bị trắng. */
export function fitWithinPixels(width: number, height: number, maxPixels: number = MAX_CANVAS_PIXELS): { width: number; height: number } {
  if (width * height <= maxPixels) return { width, height };
  const scale = Math.sqrt(maxPixels / (width * height));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export type EditorFileProblem =
  | { code: "unsupportedType"; ext: string }
  | { code: "empty" }
  | { code: "imageTooLarge"; maxMb: number }
  | { code: "fileTooLarge"; maxMb: number };

/** Lý do không tải file này lên ô soạn thảo của `kind` (null = được tải). */
export function editorFileProblem(kind: EditorUploadKind, file: { name: string; size: number }): EditorFileProblem | null {
  const ext = fileExtension(file.name);
  if (!ext || !Object.hasOwn(EDITOR_ALLOWED_TYPES[kind], ext)) return { code: "unsupportedType", ext };
  if (file.size === 0) return { code: "empty" };
  const limit = editorUploadLimit(kind, file.name);
  if (file.size <= limit) return null;
  const maxMb = Math.round(limit / MB);
  return editorMediaType(file.name) === "image" ? { code: "imageTooLarge", maxMb } : { code: "fileTooLarge", maxMb };
}

export type PreparedEditorFile =
  /** heicFailed: ảnh HEIC không đổi được sang JPEG → tải file gốc (thành chip 📎), cần báo người dùng. */
  | { ok: true; file: File; heicFailed: boolean }
  | { ok: false; problem: EditorFileProblem; heicFailed: boolean };

/** Đổi HEIC → JPEG (trình duyệt); trả null khi không đổi được. */
export type HeicConverter = (file: File) => Promise<File | null>;

/** Tên file → đuôi đúng, HEIC → JPEG (nếu được), rồi kiểm loại / dung lượng. Không ném lỗi khi convertHeic lỗi. */
export async function prepareEditorFile(kind: EditorUploadKind, original: File, convertHeic: HeicConverter): Promise<PreparedEditorFile> {
  const name = nameWithExtension(original.name, original.type);
  let file = name === original.name ? original : new File([original], name, { type: original.type, lastModified: original.lastModified });
  let heicFailed = false;
  if (isHeicFile(file)) {
    const jpeg = await convertHeic(file).catch(() => null);
    if (jpeg) file = jpeg;
    else heicFailed = true;
  }
  const problem = editorFileProblem(kind, file);
  return problem ? { ok: false, problem, heicFailed } : { ok: true, file, heicFailed };
}
