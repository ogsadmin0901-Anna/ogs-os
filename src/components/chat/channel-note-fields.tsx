"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { useChatT } from "@/components/chat/chat-locale";
import { PURPOSE_MAX, RETENTION_NOTE_MAX } from "@/lib/chat/chat-channel-model";
import { cn } from "@/lib/utils";

// Ô Mục đích + Quy tắc lưu của kênh (OGS-37) — dùng ở Tạo kênh công ty, Tạo kênh dự án và hộp Sửa ở đầu kênh.

export function ChannelNoteFields({
  purpose,
  retentionNote,
  onPurposeChange,
  onRetentionChange,
  disabled,
}: {
  purpose: string;
  retentionNote: string;
  onPurposeChange: (value: string) => void;
  onRetentionChange: (value: string) => void;
  disabled?: boolean;
}) {
  const t = useChatT();
  const purposeId = useId();
  const retentionId = useId();
  const retentionHintId = useId();
  const purposeLen = purpose.trim().length;
  const retentionLen = retentionNote.trim().length;
  return (
    <>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={purposeId} className="text-[13px]">
            {t("form.purpose")} <span className="font-normal text-slate-400">{t("form.optional")}</span>
          </Label>
          <Counter n={purposeLen} max={PURPOSE_MAX} />
        </div>
        <textarea
          id={purposeId}
          value={purpose}
          onChange={(e) => onPurposeChange(e.target.value)}
          placeholder={t("form.purposePlaceholder")}
          maxLength={PURPOSE_MAX + 50}
          rows={2}
          disabled={disabled}
          className="mt-1.5 w-full resize-y rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:opacity-60"
        />
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={retentionId} className="text-[13px]">
            {t("form.retention")} <span className="font-normal text-slate-400">{t("form.optional")}</span>
          </Label>
          <Counter n={retentionLen} max={RETENTION_NOTE_MAX} />
        </div>
        <Input
          id={retentionId}
          value={retentionNote}
          onChange={(e) => onRetentionChange(e.target.value)}
          placeholder={t("form.retentionPlaceholder")}
          maxLength={RETENTION_NOTE_MAX + 50}
          aria-describedby={retentionHintId}
          disabled={disabled}
          className="mt-1.5"
        />
        <p id={retentionHintId} className="mt-1 text-[11px] text-slate-500">
          {t("form.retentionHint")}
        </p>
      </div>
    </>
  );
}

function Counter({ n, max }: { n: number; max: number }) {
  if (n < max * 0.8) return null;
  return <span className={cn("text-[11px] tabular-nums", n > max ? "font-semibold text-red-600" : "text-slate-400")}>{n}/{max}</span>;
}
