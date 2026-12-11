"use client";

import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { CloudUpload, Paperclip } from "lucide-react";
import { CHAT_KIND_MAX_BYTES, CHAT_MAX_ATTACHMENTS } from "@/lib/chat-attachments";
import { cn } from "@/lib/utils";
import { namePastedFile } from "./upload-io";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Ba lối đưa tệp vào ô soạn tin: nút 📎, kéo thả vào vùng chat, dán (Ctrl/⌘+V) ảnh từ clipboard.

const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));
export const CHAT_LIMITS_HINT = (t: Translate) => (t("anhMBVideoMBTep", { value: mb(CHAT_KIND_MAX_BYTES.IMAGE), value2: mb(CHAT_KIND_MAX_BYTES.VIDEO), value3: mb(
  CHAT_KIND_MAX_BYTES.FILE,
), CHAT_MAX_ATTACHMENTS }));

/** Kiểu nút icon trong ô soạn tin (📎, emoji) — dùng chung để hai nút đồng bộ. */
export const COMPOSER_ICON_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-200 active:scale-95 disabled:pointer-events-none disabled:opacity-40";

/** Nút 📎 + input file ẩn (chọn nhiều). */
export function AttachButton({ onFiles, disabled, className }: { onFiles: (files: File[]) => void; disabled?: boolean; className?: string }) {
  const t = useTranslations("components.chat.attachments.composerAttach");
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        aria-label={t("dinhKemTep")}
        title={t("dinhKemAnhVideoTep", { CHAT_LIMITS_HINT: CHAT_LIMITS_HINT(t) })}
        className={cn(COMPOSER_ICON_BUTTON, className)}
      >
        <Paperclip className="size-4" />
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        data-testid="chat-file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = ""; // chọn lại đúng tệp đó vẫn kích hoạt onChange
          onFiles(files);
        }}
      />
    </>
  );
}

/** Tệp trong sự kiện dán (ảnh chụp màn hình…) — rỗng nếu chỉ dán chữ (khi đó để trình duyệt dán bình thường). */
export function filesFromPaste(e: ClipboardEvent): File[] {
  const files = Array.from(e.clipboardData?.files ?? []);
  return files.map((file, i) => namePastedFile(file, i));
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

/** Vùng nhận kéo thả tệp, phủ lớp hướng dẫn khi đang kéo tệp vào. */
export function FileDropZone({
  onFiles,
  children,
  className,
  label: labelProp,
}: {
  onFiles: (files: File[]) => void;
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  const t = useTranslations("components.chat.attachments.composerAttach");
  const label = labelProp ?? t("thaTepVaoDayDe");
  const [depth, setDepth] = useState(0);
  const active = depth > 0;
  return (
    <div
      className={cn("relative", className)}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDepth((d) => d + 1);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        setDepth((d) => Math.max(0, d - 1));
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDepth(0);
        onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {children}
      {active && (
        <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-400 bg-blue-50/90 text-center backdrop-blur-[2px] motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-white text-blue-600 shadow-sm ring-1 ring-blue-100">
            <CloudUpload className="size-6" />
          </span>
          <p className="text-[14px] font-semibold text-blue-700">{label}</p>
          <p className="px-4 text-[11px] text-blue-600/80">{CHAT_LIMITS_HINT(t)}</p>
        </div>
      )}
    </div>
  );
}
