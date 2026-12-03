"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { removeTrainingFile, setTrainingFileCaption, uploadTrainingFile } from "@/actions/agent-training";
import { actionErrorMessage } from "@/lib/action-error";
import { MEMORY_LIMITS } from "@/lib/agent/memory-model";
import type { TrainingDetail, TrainingFileView } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { FIELD, FOCUS, SECONDARY_BUTTON } from "./training-ui";

// Ảnh / tệp minh hoạ của 1 mục — cho người xem; agent chỉ đọc CHÚ THÍCH nên bắt buộc ghi chú thích khi tải lên.

/** Server action nhận tối đa 5MB (next.config.ts) — chặn sớm phía trình duyệt. */
const MAX_BYTES = 4 * 1024 * 1024;
const ACCEPT = ".png,.jpg,.jpeg,.gif,.webp,.pdf,.md,.txt";

interface TrainingFilesProps {
  item: TrainingDetail;
  onChanged: (next: TrainingDetail) => void;
}

export function TrainingFiles({ item, onChanged }: TrainingFilesProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const full = item.files.length >= MEMORY_LIMITS.files;

  async function run(fn: () => Promise<TrainingDetail>, ok: string): Promise<boolean> {
    setBusy(true);
    try {
      onChanged(await fn());
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được, thử lại"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function pick(next: File | undefined) {
    if (!next) return;
    if (next.size > MAX_BYTES) {
      toast.error("File tối đa 4 MB — thu nhỏ ảnh rồi thử lại");
      return;
    }
    setFile(next);
  }

  async function upload() {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    form.set("caption", caption);
    if (await run(() => uploadTrainingFile(item.id, form), "Đã thêm ảnh")) {
      setFile(null);
      setCaption("");
    }
  }

  return (
    <div className="space-y-3 px-1">
      {item.files.length === 0 && <p className="text-[12px] text-slate-500">Chưa có ảnh. Ảnh để người xem hiểu nhanh; agent chỉ đọc chú thích.</p>}
      <ul className="space-y-2">
        {item.files.map((f) => (
          <FileRow
            key={f.id}
            file={f}
            busy={busy}
            onCaption={(text) => run(() => setTrainingFileCaption(f.id, text), "Đã lưu chú thích")}
            onRemove={() => run(() => removeTrainingFile(f.id), "Đã gỡ ảnh")}
          />
        ))}
      </ul>

      {!full && (
        <div className="space-y-2 rounded-lg border border-dashed border-slate-300 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={() => inputRef.current?.click()}>
              {file ? "Chọn file khác" : "Chọn ảnh / tệp"}
            </button>
            {file && <span className="min-w-0 truncate text-[12px] text-slate-600">{file.name}</span>}
          </div>
          {file && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={MEMORY_LIMITS.caption}
                placeholder="Chú thích: ảnh này cho thấy gì?"
                aria-label="Chú thích ảnh"
                className={cn(FIELD, "min-w-0 flex-1")}
              />
              <button
                type="button"
                className={cn(SECONDARY_BUTTON, "border-blue-600 text-blue-700 hover:bg-blue-50")}
                disabled={busy || !caption.trim()}
                onClick={upload}
              >
                {busy ? "Đang tải…" : "Tải lên"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FileRow({
  file,
  busy,
  onCaption,
  onRemove,
}: {
  file: TrainingFileView;
  busy: boolean;
  onCaption: (text: string) => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState(file.caption ?? "");
  const changed = text.trim() !== (file.caption ?? "");
  return (
    <li className="flex items-start gap-3 rounded-lg border border-slate-200 p-2">
      <a href={file.url} target="_blank" rel="noreferrer" className={cn("shrink-0 rounded", FOCUS)} title={file.fileName}>
        {file.isImage ? (
          // eslint-disable-next-line @next/next/no-img-element -- ảnh R2 công khai, kích thước tuỳ ý: không qua next/image
          <img src={file.url} alt={file.caption ?? file.fileName} width={64} height={64} loading="lazy" className="size-16 rounded object-cover" />
        ) : (
          <span className="flex size-16 items-center justify-center rounded bg-slate-100 text-[11px] font-semibold uppercase text-slate-600">
            {file.fileName.split(".").pop()?.slice(0, 4) ?? "file"}
          </span>
        )}
      </a>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="truncate text-[12px] text-slate-500">{file.fileName}</p>
        <div className="flex items-center gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MEMORY_LIMITS.caption}
            placeholder="Chú thích (agent đọc dòng này)"
            aria-label={`Chú thích ${file.fileName}`}
            className={cn(FIELD, "h-8 min-w-0 flex-1")}
          />
          {changed && (
            <button type="button" disabled={busy || !text.trim()} onClick={() => onCaption(text)} className={cn("text-[12px] font-medium text-blue-700 hover:underline disabled:opacity-50", FOCUS, "rounded")}>
              Lưu
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={onRemove}
        aria-label={`Gỡ ${file.fileName}`}
        className={cn("flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50", FOCUS)}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </li>
  );
}
