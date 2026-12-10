"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Hộp "Góp ý" (chờ duyệt code) / "Yêu cầu sửa tiếp" (đã xong) của khối Duyệt code: ô bắt buộc (1–2000 ký tự, server kiểm lại); gửi →
// Agent Dev sửa tiếp trên cùng nhánh. Chữ của hộp theo `copy` (mặc định = Góp ý).

const NOTE_MAX = 2000;

export interface CodeChangesCopy {
  title: string;
  hint: string;
  placeholder: string;
  submit: string;
}

export const CHANGES_COPY = (t: Translate): CodeChangesCopy => ({
  title: t("gopYChoAgentDev"),
  hint: t("ghiRoCanSuaGi"),
  placeholder: t("canSuaGi"),
  submit: t("guiGopY"),
});

export const FOLLOW_UP_COPY = (t: Translate): CodeChangesCopy => ({
  title: t("yeuCauAgentDevSua"),
  hint: t("viecDaXongVaCode"),
  placeholder: t("canSuaLamThemGi"),
  submit: t("guiYeuCau"),
});

interface CodeChangesDialogProps {
  open: boolean;
  busy: boolean;
  copy?: CodeChangesCopy;
  onCancel: () => void;
  onSubmit: (note: string) => void | Promise<void>;
}

export function CodeChangesDialog({ open, busy, copy: copyProp, onCancel, onSubmit }: CodeChangesDialogProps) {
  const t = useTranslations("components.spaces.codeReviewChangesDialog");
  const copy = copyProp ?? CHANGES_COPY(t);
  const titleId = useId();
  const [note, setNote] = useState("");
  const panelRef = useFocusTrap<HTMLFormElement>({ active: open });

  // Giữ onCancel / busy mới nhất trong ref: cha tạo onCancel mới mỗi lần render (poll, đổi busy) — không để nó chạy lại effect.
  const live = useRef({ busy, onCancel });
  live.current = { busy, onCancel };

  // Xoá ô chỉ khi hộp MỞ (không xoá giữa lúc gõ hay sau khi gửi lỗi — giữ nguyên chữ để gửi lại).
  useEffect(() => {
    if (open) setNote("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || live.current.busy) return;
      e.stopPropagation();
      live.current.onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open) return null;
  const empty = note.trim().length === 0;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <form ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onSubmit={(e) => { e.preventDefault(); if (!empty && !busy) void onSubmit(note.trim()); }}
        className="relative w-[min(92vw,460px)] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">{copy.title}</h3>
        <p className="mt-1 text-[13px] text-slate-500">{copy.hint}</p>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} rows={5} required disabled={busy}
          aria-label={copy.title} placeholder={copy.placeholder} className="mt-3 text-[13px]" />
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>{t("huy")}</Button>
          <Button type="submit" size="sm" disabled={empty || busy} aria-busy={busy || undefined}>{busy ? t("dangGui") : copy.submit}</Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
