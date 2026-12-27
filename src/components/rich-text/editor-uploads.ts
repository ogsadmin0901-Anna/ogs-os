import type { Editor, JSONContent } from "@tiptap/core";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";
import { uploadEntityFileWithProgress, type UploadedFile } from "@/lib/upload-client";
import { FILE_CHIP_CLASS, editorMediaType, fileChipText, type EditorMediaType, type EditorUploadTarget } from "@/lib/rich-media";
import { isHeicFile, nameWithExtension, prepareEditorFile, type EditorFileProblem } from "@/lib/editor-upload-model";
import { addPlaceholder, createPlaceholderElement, findPlaceholder, removePlaceholder } from "@/components/rich-text/upload-placeholder";
import { heicToJpeg } from "@/components/rich-text/heic-to-jpeg";
import type { Translate } from "@/i18n/translate";

// Dán / kéo thả / chọn file trong RichTextEditor → tải lên route của thực thể đang sửa (kiểm quyền SỬA + thư mục R2
// riêng: tasks/ bugs/ test-cases/ goals/ feedback/) → chèn ảnh / video / chip tệp vào đúng chỗ.
//  - target undefined: ô soạn thảo không gắn thực thể nào (vd timeline khách hàng) → báo không hỗ trợ.
//  - target null: thực thể chưa tồn tại (form tạo mới) → nhắc lưu trước, KHÔNG tải file mồ côi.
// Chạy trên TRÌNH DUYỆT: chữ báo lấy qua `text` (useTranslations của component truyền vào) — KHÔNG dùng next-intl/server ở đây
// (OGS-296: getTranslations của server ném lỗi trên trình duyệt trước khi tải, lỗi bị nuốt → chọn / dán / kéo thả ảnh không có gì xảy ra).
// Mọi lỗi lúc chuẩn bị / tải đều hiện toast, không im lặng.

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

/** Chữ báo của ô soạn thảo: placeholder = "components.richText.uploadPlaceholder", messages = "components.richText.editorUploads". */
export interface EditorUploadText {
  placeholder: Translate;
  messages: Translate;
}

/** Câu báo vì sao file không được tải (sai loại / rỗng / quá lớn). */
export function editorFileProblemMessage(t: Translate, fileName: string, problem: EditorFileProblem): string {
  switch (problem.code) {
    case "unsupportedType":
      return t("unsupportedType", { name: fileName, ext: problem.ext || "?" });
    case "empty":
      return t("empty", { name: fileName });
    case "imageTooLarge":
      return t("imageTooLarge", { name: fileName, max: problem.maxMb });
    case "fileTooLarge":
      return t("fileTooLarge", { name: fileName, max: problem.maxMb });
  }
}

async function uploadOne(
  editor: Editor,
  target: EditorUploadTarget,
  original: File,
  pos: number,
  text: EditorUploadText,
  track?: UploadTracker,
): Promise<void> {
  const t = text.messages;
  // Ô "đang tải" hiện ngay (kể cả lúc đang đổi HEIC → JPEG) để người dùng thấy đã nhận file.
  const id = `upload-${Date.now()}-${++placeholderSeq}`;
  const guessName = nameWithExtension(original.name, original.type);
  const guessType: EditorMediaType = isHeicFile({ name: guessName, type: original.type }) ? "image" : editorMediaType(guessName);
  let placed = false;
  track?.(1);
  try {
    const { element, setProgress } = createPlaceholderElement(text.placeholder, guessName, guessType);
    editor.view.dispatch(addPlaceholder(editor.state.tr, id, pos, element));
    placed = true;

    const prepared = await prepareEditorFile(target.kind, original, heicToJpeg);
    if (prepared.heicFailed) toast.warning(t("heicNotShown", { name: guessName }));
    if (!prepared.ok) {
      toast.error(editorFileProblemMessage(t, guessName, prepared.problem));
      return;
    }
    const file = prepared.file;
    const uploaded = await uploadEntityFileWithProgress(target.kind, target.entityId, file, setProgress);
    placed = false;
    placeUploaded(editor, id, editorMediaType(file.name), uploaded);
  } catch (err) {
    toast.error(t("uploadFailedFor", { name: guessName, reason: actionErrorMessage(err, t("uploadFailed")) }));
  } finally {
    if (placed) dropPlaceholder(editor, id);
    track?.(-1);
  }
}

/** Tải `files` lên và chèn tại `pos` (mỗi file một widget tiến độ, chạy song song). */
export function insertEditorFiles(
  editor: Editor,
  target: EditorUploadTarget | null | undefined,
  files: readonly File[],
  pos: number,
  text: EditorUploadText,
  track?: UploadTracker,
): void {
  if (files.length === 0 || editor.isDestroyed || !editor.isEditable) return;
  const state = editorUploadState(target);
  if (state !== "ready" || !target) {
    if (state === "needsSave") toast.warning(text.messages("needsSave"));
    else toast.info(text.messages("unsupportedEditor"));
    return;
  }
  const safePos = Math.max(0, Math.min(pos, editor.state.doc.content.size));
  for (const file of files) {
    uploadOne(editor, target, file, safePos, text, track).catch((err: unknown) => {
      toast.error(actionErrorMessage(err, text.messages("uploadFailed")));
    });
  }
}
