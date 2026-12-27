"use client";

import { sourceLabel } from "@/lib/corp-memory/model";
import type { MemoryFileDetail } from "@/lib/corp-memory/types";
import { cn } from "@/lib/utils";
import { MemoryMarkdown } from "./memory-markdown";
import { DANGER_GHOST_BUTTON, FOCUS, formatWhen, GHOST_BUTTON, PRIMARY_BUTTON, SourceBadge } from "./memory-ui";
import { useTranslations } from "next-intl";

// Xem 1 file: nội dung md đã định dạng + Sửa / Đổi tên / Lịch sử / Tải xuống / Xoá. File tự nạp: không Sửa / Đổi tên (ghi rõ lý do).

interface MemoryFileViewProps {
  file: MemoryFileDetail;
  backLabel: string;
  onBack: () => void;
  onEdit: () => void;
  onRename: () => void;
  onHistory: () => void;
  onDelete: () => void;
}

function download(file: MemoryFileDetail) {
  const url = URL.createObjectURL(new Blob([file.contentMd], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
}

export function MemoryFileView({ file, backLabel, onBack, onEdit, onRename, onHistory, onDelete }: MemoryFileViewProps) {
  const t = useTranslations("components.corpMemory.memoryFileView");
  return (
    <article>
      <button type="button" onClick={onBack} className={cn("mb-2 inline-flex items-center gap-1 rounded text-[12px] font-medium text-slate-500 hover:text-slate-800", FOCUS)}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 18l-6-6 6-6" />
        </svg>
        {backLabel}
      </button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {/* OGS-279: tên file to hơn H1 của nội dung (18px). */}
          <h2 className="flex flex-wrap items-center gap-2 text-[20px] font-semibold leading-snug text-slate-900">
            <span className="min-w-0 break-words">{file.name}</span>
            <SourceBadge source={file.source} />
          </h2>
          <p className="mt-0.5 break-all text-[12px] text-slate-500">{file.path}</p>
          <p className="mt-0.5 text-[13px] text-slate-500">
            {t("sua", { value: formatWhen(file.updatedAt), value2: file.updatedByName ?? (file.readOnly ? t("tuNap") : t("agent")) })}
          </p>
        </div>
        {!file.readOnly && (
          <button type="button" className={PRIMARY_BUTTON} onClick={onEdit}>
            {t("sua2")}
          </button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1 border-b border-slate-200/70 pb-2">
        {!file.readOnly && (
          <button type="button" className={GHOST_BUTTON} onClick={onRename}>
            {t("doiTen")}
          </button>
        )}
        <button type="button" className={GHOST_BUTTON} onClick={onHistory}>
          {t("lichSu")}
        </button>
        <button type="button" className={GHOST_BUTTON} onClick={() => download(file)}>
          {t("taiXuong")}
        </button>
        <button type="button" className={DANGER_GHOST_BUTTON} onClick={onDelete}>
          {t("xoa")}
        </button>
      </div>
      {file.readOnly && (
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
          {t("fileTuNapTuMoi", { value: sourceLabel(file.source) })}
        </p>
      )}
      {file.source === "agent" && (
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
          {t("agentGhiFileNayKhi")}
        </p>
      )}
      {file.summary && <p className="mt-3 text-[13px] text-slate-600">{file.summary}</p>}
      <div className="mt-3 rounded-lg border border-slate-200 px-3 py-3 sm:px-4">
        <MemoryMarkdown content={file.contentMd} />
      </div>
    </article>
  );
}
