"use client";

import { FileText, LoaderCircle, X } from "lucide-react";
import { formatFileSize } from "@/lib/rich-media";
import { safeHttpUrl } from "@/lib/utils";
import type { DailyAttachment } from "@/lib/work-week/types";
import { isImageAttachment } from "./daily-report-format";
import type { PendingUpload } from "./use-daily-uploads";
import { useTranslations } from "next-intl";

// File đính kèm báo cáo ngày: lưới ảnh + danh sách tệp (chỉ xem) và chip trong form (ảnh thu nhỏ / icon, tên, dung lượng, ×).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

/** Chỉ xem: ảnh → lưới thumbnail (bấm mở ảnh gốc tab mới), tệp khác → link tải về. */
export function DailyAttachmentGallery({ files }: { files: readonly DailyAttachment[] }) {
  if (files.length === 0) return null;
  const images = files.filter(isImageAttachment);
  const others = files.filter((f) => !isImageAttachment(f));
  return (
    <div className="space-y-2" data-testid="daily-attachments">
      {images.length > 0 && (
        <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {images.map((file) => (
            <li key={file.url}>
              <a
                href={safeHttpUrl(file.url)}
                target="_blank"
                rel="noopener noreferrer"
                title={file.name}
                className={`block aspect-square overflow-hidden rounded-md border border-slate-200 bg-slate-50 hover:border-blue-400 ${FOCUS_RING}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- ảnh R2 công khai; domain R2 theo env nên không qua next/image. */}
                <img src={safeHttpUrl(file.url)} alt={file.name} loading="lazy" className="h-full w-full object-cover" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <ul className="space-y-1">
          {others.map((file) => (
            <li key={file.url}>
              <a
                href={safeHttpUrl(file.url)}
                target="_blank"
                rel="noopener noreferrer"
                download={file.name}
                className={`flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5 text-[13px] text-slate-700 hover:border-blue-300 hover:bg-blue-50/40 ${FOCUS_RING}`}
              >
                <FileText className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-slate-500">{formatFileSize(file.size)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Trong form: chip từng file (bỏ được) + chip đang tải (spinner). */
export function DailyAttachmentChips({
  files,
  pending,
  onRemove,
}: {
  files: readonly DailyAttachment[];
  pending: readonly PendingUpload[];
  onRemove: (url: string) => void;
}) {
  const t = useTranslations("components.calendar.workWeek.daily.dailyAttachments");
  if (files.length === 0 && pending.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t("tepDinhKem")} data-testid="daily-attachment-chips">
      {files.map((file) => (
        <li
          key={file.url}
          className="flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-white py-1 pl-1 pr-1.5 text-[12px]"
        >
          {isImageAttachment(file) ? (
            <a href={safeHttpUrl(file.url)} target="_blank" rel="noopener noreferrer" className="shrink-0" title={t("moAnh")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- ảnh R2 công khai; domain R2 theo env nên không qua next/image. */}
              <img src={safeHttpUrl(file.url)} alt={file.name} className="h-8 w-8 rounded object-cover" />
            </a>
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-slate-100">
              <FileText className="h-4 w-4 text-slate-500" aria-hidden />
            </span>
          )}
          <span className="min-w-0">
            <span className="block max-w-[11rem] truncate font-medium text-slate-700" title={file.name}>
              {file.name}
            </span>
            <span className="block tabular-nums text-[11px] text-slate-500">{formatFileSize(file.size)}</span>
          </span>
          <button
            type="button"
            onClick={() => onRemove(file.url)}
            aria-label={t("boTep", { name: file.name })}
            className={`ml-0.5 shrink-0 rounded p-0.5 text-slate-500 hover:bg-red-50 hover:text-red-600 ${FOCUS_RING}`}
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </li>
      ))}
      {pending.map((item) => (
        <li
          key={item.id}
          className="flex max-w-full items-center gap-1.5 rounded-md border border-dashed border-slate-300 bg-slate-50 px-2 py-1 text-[12px] text-slate-600"
          role="status"
        >
          <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600" aria-hidden />
          <span className="max-w-[11rem] truncate">{item.name}</span>
          <span className="sr-only">{t("dangTaiLen")}</span>
        </li>
      ))}
    </ul>
  );
}
