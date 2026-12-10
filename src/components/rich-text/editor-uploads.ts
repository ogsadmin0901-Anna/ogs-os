import type { Editor, JSONContent } from "@tiptap/core";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";
import { uploadEntityFileWithProgress, type UploadedFile } from "@/lib/upload-client";
import {
  FILE_CHIP_CLASS,
  UPLOAD_NEEDS_SAVE_HINT,
  UPLOAD_UNSUPPORTED_HINT,
  editorMediaType,
  editorUploadLimit,
  fileChipText,
  tooLargeMessage,
  type EditorMediaType,
  type EditorUploadTarget,
} from "@/lib/rich-media";
import { addPlaceholder, createPlaceholderElement, findPlaceholder, removePlaceholder } from "@/components/rich-text/upload-placeholder";
import { getTranslations } from "next-intl/server";

// Dán / kéo thả / chọn file trong RichTextEditor → tải lên route của thực thể đang sửa (kiểm quyền SỬA + thư mục R2
// riêng: tasks/ bugs/ test-cases/ goals/ feedback/) → chèn ảnh / video / chip tệp vào đúng chỗ.
//  - target undefined: ô soạn thảo không gắn thực thể nào (vd timeline khách hàng) → báo không hỗ trợ.
//  - target null: thực thể chưa tồn tại (form tạo mới) → nhắc lưu trước, KHÔNG tải file mồ côi.

export type EditorUploadState = "ready" | "needsSave" | "off";

export function editorUploadState(target: EditorUploadTarget | null | undefined): EditorUploadState {
  if (target === undefined) return "off";
  return target && target.entityId ? "ready" : "needsSave";
}

let placeholderSeq = 0;

/** Báo số file đang tải của 1 ô soạn thảo: +1 khi bắt đầu, -1 khi xong / lỗi (form khoá nút Gửi khi còn file đang tải — OGS-8). */
export type UploadTracker = (delta: 1 | -1) => void;

/**
 * File cần tải lên từ sự kiện dán. Dán từ Excel / Word / Google Docs mang cả HTML có chữ lẫn 1 ảnh chụp vùng chọn →
 * để ProseMirror dán HTML (bảng / chữ) như cũ; chỉ coi là dán file khi HTML không có chữ (ảnh chụp màn hình,
 * "Sao chép hình ảnh" trên trình duyệt, file copy từ Finder).
 */
export function pastedFiles(data: DataTransfer | null): File[] {
  const files = Array.from(data?.files ?? []);
  if (files.length === 0) return files;
  const html = data?.getData("text/html") ?? "";
  const htmlText = html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
  return htmlText ? [] : files;
}

function contentFor(type: EditorMediaType, file: UploadedFile): JSONContent | JSONContent[] {
  if (type === "image") return { type: "image", attrs: { src: file.fileUrl, alt: file.fileName } };
  if (type === "video") return { type: "video", attrs: { src: file.fileUrl, title: file.fileName } };
  return [
    {
      type: "text",
      text: fileChipText(file.fileName, file.fileSize),
      marks: [{ type: "link", attrs: { href: file.fileUrl, class: FILE_CHIP_CLASS } }],
    },
    { type: "text", text: " " },
  ];
}

function dropPlaceholder(editor: Editor, id: string): void {
  if (!editor.isDestroyed) editor.view.dispatch(removePlaceholder(editor.state.tr, id));
}

/** Chèn file đã tải vào chỗ của widget; widget đã mất (đoạn bị xoá) hoặc editor đã đóng → bỏ qua. */
function placeUploaded(editor: Editor, id: string, type: EditorMediaType, file: UploadedFile): void {
  if (editor.isDestroyed) return;
  const pos = findPlaceholder(editor.state, id);
  dropPlaceholder(editor, id);
  if (pos === null) return;
  editor.chain().insertContentAt(pos, contentFor(type, file), { updateSelection: false }).run();
}

async function uploadOne(editor: Editor, target: EditorUploadTarget, file: File, pos: number, track?: UploadTracker): Promise<void> {
  const tlLibText = await getTranslations("common.libText");
  const tUploadPlaceholder = await getTranslations("components.richText.uploadPlaceholder");
  const limit = editorUploadLimit(target.kind, file.name);
  if (file.size > limit) {
    toast.error(tooLargeMessage(file.name, limit));
    return;
  }
  const type = editorMediaType(file.name);
  const id = `upload-${Date.now()}-${++placeholderSeq}`;
  const { element, setProgress } = createPlaceholderElement(tUploadPlaceholder, file.name, type);
  editor.view.dispatch(addPlaceholder(editor.state.tr, id, pos, element));
  track?.(1);
  try {
    const uploaded = await uploadEntityFileWithProgress(target.kind, target.entityId, file, setProgress);
    placeUploaded(editor, id, type, uploaded);
  } catch (err) {
    dropPlaceholder(editor, id);
    toast.error(`${file.name}: ${actionErrorMessage(err, tlLibText("UPLOAD_FAILED_MESSAGE"))}`);
  } finally {
    track?.(-1);
  }
}

/** Tải `files` lên và chèn tại `pos` (mỗi file một widget tiến độ, chạy song song). */
export function insertEditorFiles(
  editor: Editor,
  target: EditorUploadTarget | null | undefined,
  files: readonly File[],
  pos: number,
  track?: UploadTracker,
): void {
  if (files.length === 0 || editor.isDestroyed || !editor.isEditable) return;
  const state = editorUploadState(target);
  if (state !== "ready" || !target) {
    toast.info(state === "needsSave" ? UPLOAD_NEEDS_SAVE_HINT : UPLOAD_UNSUPPORTED_HINT);
    return;
  }
  const safePos = Math.max(0, Math.min(pos, editor.state.doc.content.size));
  for (const file of files) void uploadOne(editor, target, file, safePos, track);
}
