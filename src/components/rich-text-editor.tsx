"use client";

import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { stripPastedColors } from "@/lib/paste-clean";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import { Color } from "@tiptap/extension-color";
import { TextStyle } from "@tiptap/extension-text-style";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from "react";
import type { EditorUploadTarget } from "@/lib/rich-media";
import { linkifyHtml } from "@/lib/linkify";
import { useMediaOrigin } from "@/components/rich-text/media-origin";
import { ImageLightbox } from "@/components/rich-text/image-lightbox";
import { SAFE_REL, SafeLink, createSafeImage, createVideo } from "@/components/rich-text/media-extensions";
import { UploadPlaceholder } from "@/components/rich-text/upload-placeholder";
import { editorUploadState, insertEditorFiles, pastedFiles, type EditorUploadText } from "@/components/rich-text/editor-uploads";
import { InsertMediaButton } from "@/components/rich-text/insert-media-button";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";

interface Props {
  value: string;
  onChange?: (html: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  readOnly?: boolean;
  /**
   * Thực thể nhận ảnh / tệp dán, kéo thả hoặc chọn bằng nút "Chèn ảnh/tệp" (upload theo quyền SỬA thực thể đó).
   * null = thực thể chưa lưu (form tạo mới) → nút mờ + nhắc "Lưu trước…"; bỏ trống = ô soạn thảo không nhận file.
   */
  upload?: EditorUploadTarget | null;
  /** true khi còn ảnh / tệp đang tải lên, false khi đã xong hết (form khoá nút Gửi / Lưu trong lúc tải). */
  onUploadingChange?: (uploading: boolean) => void;
  /**
   * OGS-228: chế độ gọn cho form tạo việc (điện thoại 390px) — thanh công cụ 1 hàng (Đậm, Nghiêng, Danh sách, Checklist, Link, Đính
   * kèm; các nút còn lại gom vào nút "Thêm"), ô soạn thấp và tự cao lên khi gõ. Mặc định tắt: màn chi tiết việc, bình luận… giữ thanh đầy đủ.
   */
  compact?: boolean;
}

/** Ảnh / video / chip tệp trong nội dung (chip: link có class "rte-file" — xem lib/rich-media). */
const MEDIA_CONTENT_CLASS = [
  "[&_a.rte-file]:inline-flex [&_a.rte-file]:max-w-full [&_a.rte-file]:items-center [&_a.rte-file]:rounded-md",
  "[&_a.rte-file]:border [&_a.rte-file]:border-slate-200 [&_a.rte-file]:bg-slate-50 [&_a.rte-file]:px-1.5 [&_a.rte-file]:py-0.5",
  "[&_a.rte-file]:font-medium [&_a.rte-file]:text-slate-700 [&_a.rte-file]:no-underline [&_a.rte-file]:transition-colors",
  "[&_a.rte-file:hover]:border-blue-300 [&_a.rte-file:hover]:bg-blue-50 [&_a.rte-file:hover]:text-blue-700",
  "[&_.ProseMirror-selectednode]:outline-2 [&_.ProseMirror-selectednode]:outline-offset-2 [&_.ProseMirror-selectednode]:outline-blue-400",
].join(" ");

/** Chế độ xem nằm trong <button> "bấm để sửa": bấm link / chip tệp / video thì KHÔNG mở chế độ sửa. */
function keepMediaClicks(event: MouseEvent<HTMLDivElement>) {
  if ((event.target as Element).closest("a[href], video")) event.stopPropagation();
}

function stripEmptyHtml(html: string): string {
  if (!html) return "";
  // Only strip trailing empty <p> tags and trailing <br> tags (not mid-content),
  // preserving any intentional spacing inside the document.
  let out = html.trim();
  // Remove one or more trailing empty <p>…</p> at the very end (repeatedly)
  while (/<p(\s[^>]*)?>\s*(&nbsp;|<br\s*\/?>|\s)*\s*<\/p>\s*$/i.test(out)) {
    out = out.replace(/<p(\s[^>]*)?>\s*(&nbsp;|<br\s*\/?>|\s)*\s*<\/p>\s*$/i, "").trim();
  }
  // Strip trailing standalone <br>s
  out = out.replace(/(?:<br\s*\/?>\s*)+$/i, "").trim();
  return out;
}

/** Chữ báo khi chèn ảnh / tệp — lấy trên trình duyệt bằng useTranslations (OGS-296: không dùng next-intl/server ở client). */
function useEditorUploadText(): EditorUploadText {
  const placeholder = useTranslations("components.richText.uploadPlaceholder");
  const messages = useTranslations("components.richText.editorUploads");
  return useMemo(() => ({ placeholder, messages }), [placeholder, messages]);
}

export function RichTextEditor({ value, onChange, placeholder: placeholderProp, autoFocus = false, readOnly = false, upload, onUploadingChange, compact = false }: Props) {
  // Chế độ xem: URL gõ / dán thành chữ thường cũng thành link bấm được (mở tab mới) — linkify.ts; HTML vẫn qua SafeLink.
  const tEditor = useTranslations("components.richTextEditor");
  const placeholder = placeholderProp ?? tEditor("themMoTa");
  const normalizedValue = readOnly ? linkifyHtml(stripEmptyHtml(value)) : value;
  const origin = useMediaOrigin();
  const [zoomed, setZoomed] = useState<{ src: string; alt: string } | null>(null);
  const closeZoom = useCallback(() => setZoomed(null), []);
  const mediaExtensions = useMemo(() => [createSafeImage(origin), createVideo(origin)], [origin]);
  // Handler dán / thả được gắn 1 lần lúc tạo editor → đọc thực thể đích + chữ báo mới nhất qua ref.
  const uploadText = useEditorUploadText();
  const uploadTextRef = useRef(uploadText);
  useEffect(() => {
    uploadTextRef.current = uploadText;
  }, [uploadText]);
  const uploadRef = useRef(upload);
  useEffect(() => {
    uploadRef.current = upload;
  }, [upload]);
  // Số file đang tải → báo form qua onUploadingChange (đọc qua ref: handler dán / thả gắn 1 lần lúc tạo editor).
  const onUploadingRef = useRef(onUploadingChange);
  useEffect(() => {
    onUploadingRef.current = onUploadingChange;
  }, [onUploadingChange]);
  const pendingRef = useRef(0);
  const track = useCallback((delta: 1 | -1) => {
    const before = pendingRef.current;
    pendingRef.current = Math.max(0, before + delta);
    if ((before > 0) !== (pendingRef.current > 0)) onUploadingRef.current?.(pendingRef.current > 0);
  }, []);
  const editorRef = useRef<Editor | null>(null);
  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      // StarterKit v3 đã gồm Link + Underline → tắt bản của nó, dùng SafeLink / Underline bên dưới (tránh trùng tên
      // extension: thuộc tính của 2 bản "link" trộn nhau → class / href lọt qua bộ lọc).
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: false, underline: false }),
      Underline,
      SafeLink.configure({ openOnClick: false, HTMLAttributes: { class: "text-blue-600 underline", target: "_blank", rel: SAFE_REL } }),
      ...mediaExtensions,
      UploadPlaceholder,
      Table.configure({ resizable: true, HTMLAttributes: { class: "border-collapse w-full my-3" } }),
      TableRow,
      TableHeader.configure({ HTMLAttributes: { class: "border border-slate-300 bg-slate-100 px-2 py-1 font-semibold text-left" } }),
      TableCell.configure({ HTMLAttributes: { class: "border border-slate-300 px-2 py-1" } }),
      TaskList.configure({ HTMLAttributes: { class: "list-none pl-0" } }),
      TaskItem.configure({ nested: true, HTMLAttributes: { class: "flex gap-2 items-start [&>label]:mt-1" } }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Highlight.configure({ multicolor: true }),
      TextStyle,
      Color,
      Placeholder.configure({ placeholder }),
    ],
    content: normalizedValue,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      // Dán từ nơi khác: bỏ màu chữ / màu nền mang theo (vd chữ xám nhạt khi chép từ chat) — lib/paste-clean.ts.
      transformPastedHTML: stripPastedColors,
      handlePaste(view, event) {
        const files = pastedFiles(event.clipboardData);
        if (files.length === 0 || !editorRef.current) return false;
        event.preventDefault();
        insertEditorFiles(editorRef.current, uploadRef.current, files, view.state.selection.from, uploadTextRef.current, track);
        return true;
      },
      handleDrop(view, event, _slice, moved) {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (moved || files.length === 0 || !editorRef.current) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
        insertEditorFiles(editorRef.current, uploadRef.current, files, pos, uploadTextRef.current, track);
        return true;
      },
      attributes: {
        // OGS-279: cỡ chữ theo thang chung .os-md (globals.css) — thân 15px, H1 18 / H2 16 / H3 15px; đang soạn trên điện thoại 16px
        // (.os-md-edit) để iPhone không tự phóng to. Khung chứa không cần (và không nên) ép cỡ chữ cho nội dung.
        class: `prose prose-sm max-w-none os-md ${readOnly ? "" : "os-md-edit"} ${MEDIA_CONTENT_CLASS} ${readOnly ? "[&_p]:my-0 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" : compact ? "min-h-[72px] max-h-[45vh] overflow-y-auto px-3 py-2" : "min-h-[140px] px-3 py-2"} focus:outline-none [&_p.is-editor-empty:first-child::before]:text-slate-400 [&_p.is-editor-empty:first-child::before]:content-[attr(data-placeholder)] [&_p.is-editor-empty:first-child::before]:float-left [&_p.is-editor-empty:first-child::before]:pointer-events-none [&_p.is-editor-empty:first-child::before]:h-0`,
      },
    },
    onUpdate({ editor }) {
      onChange?.(editor.getHTML());
    },
  });
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (editor && normalizedValue !== editor.getHTML()) {
      editor.commands.setContent(normalizedValue, { emitUpdate: false });
    }
  }, [normalizedValue, editor]);

  if (!editor) return null;

  if (readOnly) {
    return (
      <div
        className="[&_img]:cursor-zoom-in"
        onClick={(event) => {
          // Bấm ảnh → xem ảnh to (không mở chế độ sửa của khung chứa).
          const img = (event.target as Element).closest("img");
          if (img instanceof HTMLImageElement && img.src) {
            event.stopPropagation();
            setZoomed({ src: img.src, alt: img.alt });
            return;
          }
          keepMediaClicks(event);
        }}
      >
        <EditorContent editor={editor} />
        {zoomed && <ImageLightbox src={zoomed.src} alt={zoomed.alt} onClose={closeZoom} />}
      </div>
    );
  }

  return (
    <div className="rounded-md border border-slate-300 bg-white focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100 transition">
      <Toolbar editor={editor} upload={upload} track={track} compact={compact} />
      <EditorContent editor={editor} />
    </div>
  );
}

const TEXT_COLORS = [
  { key: "default", value: "" },
  { key: "slate", value: "#475569" },
  { key: "red", value: "#ef4444" },
  { key: "orange", value: "#f97316" },
  { key: "amber", value: "#f59e0b" },
  { key: "green", value: "#22c55e" },
  { key: "blue", value: "#3b82f6" },
  { key: "violet", value: "#8b5cf6" },
];

const HIGHLIGHT_COLORS = [
  { key: "none", value: "" },
  { key: "yellow", value: "#fef08a" },
  { key: "green", value: "#bbf7d0" },
  { key: "blue", value: "#bfdbfe" },
  { key: "pink", value: "#fbcfe8" },
  { key: "red", value: "#fecaca" },
];

function Toolbar({
  editor,
  upload,
  track,
  compact,
}: {
  editor: Editor;
  upload: EditorUploadTarget | null | undefined;
  track: (delta: 1 | -1) => void;
  compact: boolean;
}) {
  const t = useTranslations("components.richTextEditor");
  const uploadText = useEditorUploadText();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  const Btn = ({ active, disabled, onClick, title, children }: { active?: boolean; disabled?: boolean; onClick: () => void; title: string; children: React.ReactNode }) => (
    <button type="button" onClick={onClick} title={title} disabled={disabled}
      className={`flex h-7 min-w-[28px] shrink-0 items-center justify-center rounded px-1.5 text-[12px] font-semibold transition-colors ${active ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"} ${disabled ? "opacity-30 cursor-not-allowed" : ""}`}>
      {children}
    </button>
  );

  const Sep = () => <div className="mx-1 h-4 w-px shrink-0 bg-slate-200" />;

  function setLink() {
    const prev = editor.getAttributes("link").href ?? "";
    const url = window.prompt("URL", prev);
    if (url === null) return;
    if (url === "") editor.chain().focus().unsetLink().run();
    else editor.chain().focus().setLink({ href: url }).run();
  }

  const headings = (
    <>
      <Btn title={t("heading1")} active={editor.isActive("heading", { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>H1</Btn>
      <Btn title={t("heading2")} active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>H2</Btn>
      <Btn title={t("heading3")} active={editor.isActive("heading", { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>H3</Btn>
    </>
  );
  const bold = <Btn title={t("boldB")} active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}><span className="font-bold">B</span></Btn>;
  const italic = <Btn title={t("italicI")} active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}><span className="italic">I</span></Btn>;
  const otherMarks = (
    <>
      <Btn title={t("underlineU")} active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}><span className="underline">U</span></Btn>
      <Btn title={t("strike")} active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}><span className="line-through">S</span></Btn>
      <Btn title={t("inlineCode")} active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}>{`</>`}</Btn>
    </>
  );
  const colors = (
    <>
      {/* Color */}
      <div className="relative group">
        <Btn title={t("textColor")} onClick={() => {}}><span style={{ borderBottom: `2px solid ${editor.getAttributes("textStyle").color || "#475569"}` }}>A</span></Btn>
        <div className="hidden group-hover:flex absolute left-0 top-full z-50 mt-1 gap-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
          {TEXT_COLORS.map((c) => (
            <button key={c.value || "default"} type="button" onClick={() => c.value ? editor.chain().focus().setColor(c.value).run() : editor.chain().focus().unsetColor().run()}
              title={t(`mau.${c.key}`)} className="h-5 w-5 rounded border border-slate-200 hover:scale-110 transition-transform"
              style={{ background: c.value || "#fff", color: c.value || "#475569", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700 }}>
              {!c.value && "×"}
            </button>
          ))}
        </div>
      </div>

      {/* Highlight */}
      <div className="relative group">
        <Btn title={t("highlight")} active={editor.isActive("highlight")} onClick={() => {}}>🖍</Btn>
        <div className="hidden group-hover:flex absolute left-0 top-full z-50 mt-1 gap-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
          {HIGHLIGHT_COLORS.map((c) => (
            <button key={c.value || "none"} type="button" onClick={() => c.value ? editor.chain().focus().toggleHighlight({ color: c.value }).run() : editor.chain().focus().unsetHighlight().run()}
              title={t(`mau.${c.key}`)} className="h-5 w-5 rounded border border-slate-200 hover:scale-110 transition-transform"
              style={{ background: c.value || "#fff" }}>
              {!c.value && <span className="text-[10px] text-slate-400">×</span>}
            </button>
          ))}
        </div>
      </div>
    </>
  );
  const bulletList = <Btn title={t("bulletList")} active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>•</Btn>;
  const orderedList = <Btn title={t("orderedList")} active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>1.</Btn>;
  const taskList = <Btn title={t("taskList")} active={editor.isActive("taskList")} onClick={() => editor.chain().focus().toggleTaskList().run()}>☑</Btn>;
  const blocks = (
    <>
      <Btn title={t("quote")} active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}>{t("text")}</Btn>
      <Btn title={t("codeBlock")} active={editor.isActive("codeBlock")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>{"{}"}</Btn>
    </>
  );
  const align = (
    <>
      <Btn title={t("alignLeft")} active={editor.isActive({ textAlign: "left" })} onClick={() => editor.chain().focus().setTextAlign("left").run()}>⇤</Btn>
      <Btn title={t("alignCenter")} active={editor.isActive({ textAlign: "center" })} onClick={() => editor.chain().focus().setTextAlign("center").run()}>↔</Btn>
      <Btn title={t("alignRight")} active={editor.isActive({ textAlign: "right" })} onClick={() => editor.chain().focus().setTextAlign("right").run()}>⇥</Btn>
    </>
  );
  const link = <Btn title={t("link")} active={editor.isActive("link")} onClick={setLink}>🔗</Btn>;
  const media = <InsertMediaButton state={editorUploadState(upload)} onFiles={(files) => insertEditorFiles(editor, upload, files, editor.state.selection.from, uploadText, track)} />;
  const tableRule = (
    <>
      <Btn title={t("insertTable")} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>▦</Btn>
      <Btn title={t("horizontalRule")} onClick={() => editor.chain().focus().setHorizontalRule().run()}>―</Btn>
    </>
  );
  const history = (
    <>
      <Btn title={t("undoZ")} disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>↶</Btn>
      <Btn title={t("redoZ")} disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>↷</Btn>
    </>
  );

  // OGS-228: thanh gọn — 1 hàng nút hay dùng + nút "Thêm" mở hàng chứa các nút còn lại (ngay dưới, không đè nội dung).
  if (compact) {
    return (
      <div className="border-b border-slate-200 bg-slate-50/50" data-rte-toolbar="compact">
        <div className="flex flex-nowrap items-center gap-0.5 px-2 py-1.5">
          {bold}
          {italic}
          <Sep />
          {bulletList}
          {taskList}
          <Sep />
          {link}
          {media}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-controls={moreId}
            title={t("themNutDinhDang")}
            className={`ml-auto flex h-7 shrink-0 items-center gap-0.5 rounded px-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${moreOpen ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {t("them")}
            <ChevronDown size={14} aria-hidden className={`transition-transform ${moreOpen ? "rotate-180" : ""}`} />
          </button>
        </div>
        {moreOpen && (
          <div id={moreId} className="flex flex-wrap items-center gap-0.5 border-t border-slate-200 px-2 py-1.5">
            {headings}
            <Sep />
            {otherMarks}
            {colors}
            <Sep />
            {orderedList}
            {blocks}
            <Sep />
            {align}
            <Sep />
            {tableRule}
            <Sep />
            {history}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-0.5 border-b border-slate-200 px-2 py-1.5 flex-wrap bg-slate-50/50">
      {/* Text style */}
      {headings}
      <Sep />

      {/* Marks */}
      {bold}
      {italic}
      {otherMarks}
      {colors}
      <Sep />

      {/* Lists */}
      {bulletList}
      {orderedList}
      {taskList}
      {blocks}
      <Sep />

      {/* Align */}
      {align}
      <Sep />

      {/* Insert */}
      {link}
      {media}
      {tableRule}
      <Sep />

      {/* History */}
      {history}
    </div>
  );
}
