"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { EditorUploadState } from "@/components/rich-text/editor-uploads";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

const LABEL = (t: Translate) => (t("chenAnhTep"));
/** Thời gian hiện lời nhắc "Lưu trước…" dưới nút (ms). */
const HINT_MS = 4000;

/**
 * Nút "Chèn ảnh/tệp" trên toolbar. Chưa lưu thực thể → nút mờ (aria-disabled, vẫn bấm được để hiện lời nhắc);
 * ô soạn thảo không hỗ trợ upload → không hiện nút.
 * OGS-296: điện thoại không có tooltip (title) và nút chỉ còn biểu tượng → bấm khi chưa lưu hiện lời nhắc ngay dưới nút (vài giây) + toast.
 */
export function InsertMediaButton({ state, onFiles }: { state: EditorUploadState; onFiles: (files: File[]) => void }) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.richText.insertMediaButton");
  const inputRef = useRef<HTMLInputElement>(null);
  const [hintOpen, setHintOpen] = useState(false);
  const blocked = state === "needsSave";
  useEffect(() => {
    if (!hintOpen) return;
    const timer = window.setTimeout(() => setHintOpen(false), HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hintOpen]);
  if (state === "off") return null;
  const needsSaveHint = tlLibText("UPLOAD_NEEDS_SAVE_HINT");

  function remindSave() {
    setHintOpen(true);
    toast.warning(needsSaveHint, { id: "rte-upload-needs-save" });
  }

  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        title={blocked ? needsSaveHint : t("hoacDanKeoThaVao", { LABEL: LABEL(t) })}
        aria-label={LABEL(t)}
        aria-disabled={blocked || undefined}
        onClick={() => (blocked ? remindSave() : inputRef.current?.click())}
        className={`flex h-7 items-center gap-1 rounded px-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
          blocked ? "cursor-not-allowed text-slate-400" : "text-slate-600 hover:bg-slate-100 active:bg-slate-200"
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
        </svg>
        <span className="hidden sm:inline">{LABEL(t)}</span>
      </button>
      {blocked && hintOpen && (
        <span
          role="status"
          data-testid="rte-needs-save-hint"
          className="pointer-events-none absolute left-0 top-full z-30 mt-1 w-max max-w-[min(16rem,70vw)] rounded-md bg-slate-800 px-2.5 py-1.5 text-[13px] font-medium leading-snug text-white shadow-lg"
        >
          {needsSaveHint}
        </span>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        data-testid="rte-file-input"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </span>
  );
}
