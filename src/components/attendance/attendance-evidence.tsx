"use client";

import { useId, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Paperclip, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { localizeActionText } from "@/lib/action-error";
import {
  EVIDENCE_ACCEPT,
  EVIDENCE_MAX,
  isEvidenceFileName,
  type ApprovalEventApi,
  type EvidenceApi,
} from "@/lib/attendance/attendance-correction-model";
import { OT_BTN_SECONDARY } from "@/components/attendance/ot-shared";
import { cn } from "@/lib/utils";

// OGS-423 — phần dùng chung của phiếu OT / đề nghị chỉnh công: ô tải bằng chứng (ảnh jpg / png hoặc PDF, tối đa 5 file — tải lên ngay khi
// chọn qua /api/upload-attendance-evidence, gửi phiếu kèm key), danh sách file (mở qua /api/v1/attendance/evidence/<id> — máy chủ kiểm
// quyền) và lịch sử duyệt (ai, lúc nào, hành động, ghi chú).

const UPLOAD_URL = "/api/upload-attendance-evidence";

export interface UploadedEvidence {
  key: string;
  fileName: string;
}

export function EvidencePicker({
  value,
  onChange,
  required,
  disabled,
  onBusyChange,
  existing = 0,
}: {
  value: readonly UploadedEvidence[];
  onChange: (next: UploadedEvidence[]) => void;
  required?: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  /** Số file phiếu đã có (sửa và gửi lại) — tổng không quá 5. */
  existing?: number;
}) {
  const t = useTranslations("components.attendance.evidence");
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const room = EVIDENCE_MAX - existing - value.length;

  const upload = async (files: File[]) => {
    setError(null);
    if (files.length > room) {
      setError(t("tooMany", { max: EVIDENCE_MAX }));
      return;
    }
    const wrong = files.find((f) => !isEvidenceFileName(f.name));
    if (wrong) {
      setError(t("wrongType", { name: wrong.name }));
      return;
    }
    setBusy(true);
    onBusyChange?.(true);
    const added: UploadedEvidence[] = [];
    try {
      for (const file of files) {
        const form = new FormData();
        form.append("scope", "attendance");
        form.append("file", file);
        try {
          const res = await fetch(UPLOAD_URL, { method: "POST", body: form });
          const body = (await res.json().catch(() => null)) as { key?: unknown; fileName?: unknown; error?: unknown } | null;
          if (!res.ok || typeof body?.key !== "string") {
            setError(typeof body?.error === "string" ? localizeActionText(body.error) : t("uploadFailed", { name: file.name }));
            break;
          }
          added.push({ key: body.key, fileName: typeof body.fileName === "string" ? body.fileName : file.name });
        } catch {
          setError(t("uploadFailed", { name: file.name }));
          break;
        }
      }
    } finally {
      if (added.length) onChange([...value, ...added]);
      setBusy(false);
      onBusyChange?.(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div data-evidence-picker>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={inputId} className="text-[12px] font-medium text-slate-600">
          {required ? t("labelRequired") : t("labelOptional")}
          {required && <span className="text-red-600"> *</span>}
        </label>
        <span className="text-[11px] text-slate-500">{t("hint", { max: EVIDENCE_MAX })}</span>
      </div>
      {value.length > 0 && (
        <ul className="mb-2 space-y-1">
          {value.map((f) => (
            <li key={f.key} className="flex min-w-0 items-center gap-2 rounded-lg border border-os-line px-2.5 py-1.5 text-[13px]">
              <Paperclip size={14} aria-hidden className="shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1 truncate">{f.fileName}</span>
              <button
                type="button"
                disabled={disabled || busy}
                onClick={() => onChange(value.filter((x) => x.key !== f.key))}
                aria-label={t("remove", { name: f.fileName })}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-os-soft disabled:opacity-50"
              >
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        multiple
        accept={EVIDENCE_ACCEPT}
        disabled={disabled || busy || room <= 0}
        className="sr-only"
        data-evidence-input
        onChange={(e) => void upload(Array.from(e.target.files ?? []))}
      />
      <button
        type="button"
        disabled={disabled || busy || room <= 0}
        onClick={() => inputRef.current?.click()}
        aria-busy={busy || undefined}
        className={cn(OT_BTN_SECONDARY, "h-8 px-2.5 text-[12px]")}
      >
        <Paperclip size={14} aria-hidden />
        {busy ? t("uploading") : t("add")}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-[12px] text-os-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function EvidenceList({ items }: { items: readonly EvidenceApi[] }) {
  const t = useTranslations("components.attendance.evidence");
  if (items.length === 0) return <p className="text-[13px] text-slate-500">{t("none")}</p>;
  return (
    <ul className="space-y-1" data-evidence-list>
      {items.map((f) => (
        <li key={f.id} className="min-w-0">
          <a
            href={f.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("open", { name: f.file_name })}
            className="inline-flex max-w-full items-center gap-1.5 text-[13px] font-medium text-os-accent hover:underline"
          >
            {f.mime_type === "application/pdf" ? <FileText size={14} aria-hidden className="shrink-0" /> : <ImageIcon size={14} aria-hidden className="shrink-0" />}
            <span className="truncate">{f.file_name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ApprovalHistory({ events }: { events: readonly ApprovalEventApi[] }) {
  const t = useTranslations("components.attendance.history");
  const fmt = useFormat();
  const actionLabel = (a: string) => (a === "submitted" || a === "approved" || a === "returned" || a === "rejected" ? t(`action.${a}`) : a);
  const levelLabel = (l: string | null) => (l === "mgr" || l === "hr" || l === "ceo" ? t(`level.${l}`) : null);
  return (
    <ol className="space-y-2" data-approval-history>
      {events.map((e, i) => (
        <li key={`${e.at}-${i}`} className="border-l-2 border-os-line pl-3 text-[13px]">
          <p className="font-medium text-os-ink">
            {actionLabel(e.action)}
            {levelLabel(e.level) && <span className="font-normal text-slate-500"> · {levelLabel(e.level)}</span>}
          </p>
          <p className="text-[12px] text-slate-500">
            {e.actor_name ?? t("unknownActor")} · {fmt.dateTime(e.at)}
          </p>
          {e.note && <p className="mt-0.5 break-words text-slate-700">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}
