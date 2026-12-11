"use client";

import { useState } from "react";
import { Film, X } from "lucide-react";
import { CHAT_MAX_ATTACHMENTS, formatFileSize } from "@/lib/chat-attachments";
import { cn } from "@/lib/utils";
import { FileTypeBadge } from "./file-visuals";
import type { ChatUploads, PendingUpload } from "./use-chat-uploads";
import { useTranslations } from "next-intl";

// Khay tệp chờ gửi phía trên ô soạn tin: ảnh / video là ô vuông xem trước, tệp là chip; đang tải có tiến độ + nút huỷ.

const percent = (p: number) => `${Math.round(p * 100)}%`;

/** Thanh tiến độ: co giãn bằng transform (không animate width). */
function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("block h-1 overflow-hidden rounded-full", className)}>
      <span
        className="block h-full origin-left rounded-full bg-current transition-transform duration-200 ease-out"
        style={{ transform: `scaleX(${Math.max(0.03, value)})` }}
      />
    </span>
  );
}

function RemoveButton({ item, onRemove }: { item: PendingUpload; onRemove: () => void }) {
  const t = useTranslations("components.chat.attachments.attachmentTray");
  const uploading = item.status === "uploading";
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={uploading ? t("huyTai", { fileName: item.fileName }) : t("bo", { fileName: item.fileName })}
      title={uploading ? t("huyTaiLen") : t("boTep")}
      className="absolute -right-1.5 -top-1.5 z-10 flex size-5 items-center justify-center rounded-full bg-slate-800 text-white shadow ring-2 ring-white transition-colors hover:bg-red-600 focus:outline-none focus-visible:ring-blue-300"
    >
      <X className="size-3" strokeWidth={2.5} />
    </button>
  );
}

function MediaTile({ item, onRemove }: { item: PendingUpload; onRemove: () => void }) {
  const [broken, setBroken] = useState(false);
  const uploading = item.status === "uploading";
  return (
    <li className="relative size-16 shrink-0" title={`${item.fileName} · ${formatFileSize(item.fileSize)}`}>
      <span className="block size-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
        {item.previewUrl && !broken ? (
          item.kind === "VIDEO" ? (
            <video src={item.previewUrl} muted preload="metadata" playsInline className="size-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- object URL cục bộ, không qua next/image.
            <img src={item.previewUrl} alt={item.fileName} onError={() => setBroken(true)} className="size-full object-cover" />
          )
        ) : (
          <span className="flex size-full items-center justify-center">
            <FileTypeBadge fileName={item.fileName} mimeType={item.mimeType} className="size-8" />
          </span>
        )}
        {item.kind === "VIDEO" && (
          <span className="absolute bottom-1 left-1 flex items-center rounded bg-slate-900/70 px-1 py-px text-white">
            <Film className="size-3" aria-hidden />
          </span>
        )}
        {uploading && (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-slate-900/50 px-2 text-white">
            <span className="text-[11px] font-semibold tabular-nums">{percent(item.progress)}</span>
            <ProgressBar value={item.progress} className="w-full bg-white/30 text-white" />
          </span>
        )}
      </span>
      <RemoveButton item={item} onRemove={onRemove} />
    </li>
  );
}

function FileTile({ item, onRemove }: { item: PendingUpload; onRemove: () => void }) {
  const uploading = item.status === "uploading";
  return (
    <li className="relative flex h-16 w-52 shrink-0 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5">
      <FileTypeBadge fileName={item.fileName} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[12px] font-medium text-slate-800" title={item.fileName}>
          {item.fileName}
        </span>
        {uploading ? (
          <span className="flex items-center gap-1.5 text-blue-600">
            <ProgressBar value={item.progress} className="flex-1 bg-blue-100" />
            <span className="text-[10px] font-semibold tabular-nums">{percent(item.progress)}</span>
          </span>
        ) : (
          <span className="text-[11px] text-slate-500">{formatFileSize(item.fileSize)}</span>
        )}
      </span>
      <RemoveButton item={item} onRemove={onRemove} />
    </li>
  );
}

/** Khay tệp chờ gửi (ẩn khi trống). */
export function AttachmentTray({ uploads }: { uploads: ChatUploads }) {
  const t = useTranslations("components.chat.attachments.attachmentTray");
  if (uploads.items.length === 0) return null;
  return (
    <div className="mb-2" aria-live="polite">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-medium text-slate-500">
          {uploads.uploading ? t("dangTaiTepLen") : t("sanSangGui")}
        </span>
        <span className="text-[11px] tabular-nums text-slate-400">
          {uploads.items.length}/{CHAT_MAX_ATTACHMENTS}
        </span>
      </div>
      <ul className="flex gap-2.5 overflow-x-auto px-1.5 pb-1 pt-2.5" aria-label={t("tepDinhKemChoGui")}>
        {uploads.items.map((item) =>
          item.kind === "FILE" ? (
            <FileTile key={item.localId} item={item} onRemove={() => uploads.remove(item.localId)} />
          ) : (
            <MediaTile key={item.localId} item={item} onRemove={() => uploads.remove(item.localId)} />
          ),
        )}
      </ul>
    </div>
  );
}
