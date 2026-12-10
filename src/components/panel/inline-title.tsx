"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { toastActionError } from "@/lib/toast-helpers";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { useTranslations } from "next-intl";

const SAVE_TONE = {
  blue: "bg-blue-600 hover:bg-blue-700",
  violet: "bg-violet-600 hover:bg-violet-700",
} as const;

interface InlineTitleProps {
  title: string;
  onSave: (title: string) => Promise<void>;
  /** Cỡ chữ / màu dùng chung cho tiêu đề và ô nhập. */
  textClassName?: string;
  tone?: keyof typeof SAVE_TONE;
  /** Không có quyền sửa → chỉ hiển thị (không bấm để sửa). */
  readOnly?: boolean;
}

/**
 * Tiêu đề sửa tại chỗ kiểu Jira cho panel / trang chi tiết: bấm tiêu đề → ô nhập + Save / Cancel
 * (Enter lưu, Esc huỷ — Esc KHÔNG đóng side panel). Không tự lưu khi blur để Cancel luôn an toàn.
 * `onSave` ném lỗi khi thất bại (ActionError) → giữ chế độ sửa + toast lỗi.
 */
export function InlineTitle({ title, onSave, textClassName = "text-[20px] font-bold leading-snug tracking-[-0.01em] text-slate-900", tone = "blue", readOnly = false }: InlineTitleProps) {
  const t = useTranslations("components.panel.inlineTitle");
  const [saved, setSaved] = useState(title);
  const [syncedFrom, setSyncedFrom] = useState(title);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  // Prop đổi (host refetch / router.refresh trên trang chi tiết) → lấy tiêu đề mới làm gốc.
  if (syncedFrom !== title) { setSyncedFrom(title); setSaved(title); }

  const trimmed = draft.trim();
  const dirty = trimmed !== saved;

  function startEdit() { setDraft(saved); setEditing(true); }
  function cancel() { setDraft(saved); setEditing(false); }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (saving) return;
    if (!trimmed) { toast.error(t("tieuDeKhongDuocDe")); return; }
    if (!dirty) { setEditing(false); return; }
    setSaving(true);
    try {
      await onSave(trimmed);
      setSaved(trimmed);
      setEditing(false);
      toast.success(t("daLuuTieuDe"));
    } catch (err) {
      toastActionError(err, t("khongLuuDuocTieuDe"));
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Escape") return;
    // Chỉ thoát sửa tiêu đề, không đóng side panel (SidePanel nghe keydown trên document — cùng node
    // với listener gốc của React → cần stopImmediatePropagation).
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    cancel();
  }

  if (readOnly) return <h1 className={`min-w-0 ${textClassName}`}>{saved}</h1>;

  if (!editing) {
    return (
      <h1 className={`min-w-0 ${textClassName}`}>
        <button type="button" onClick={startEdit} title={t("bamDeSuaTieuDe")}
          className="-mx-1 w-[calc(100%+0.5rem)] cursor-text rounded-md px-1 text-left transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300">
          {saved}
        </button>
      </h1>
    );
  }

  return (
    <form onSubmit={submit} className="min-w-0 flex-1">
      <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
        maxLength={WORK_ITEM_TITLE_MAX} disabled={saving} aria-label={t("tieuDe")}
        className={`-mx-1 w-[calc(100%+0.5rem)] rounded-md border border-blue-400 bg-white px-1 ring-2 ring-blue-100 focus:outline-none disabled:opacity-60 ${textClassName}`} />
      <div className="mt-2 flex items-center gap-2">
        <button type="submit" disabled={saving || !trimmed || !dirty}
          className={`h-8 rounded-lg px-3 text-[12px] font-medium text-white transition-colors disabled:opacity-50 ${SAVE_TONE[tone]}`}>
          {saving ? t("saving") : t("save")}
        </button>
        <button type="button" onClick={cancel} disabled={saving} className="text-[12px] text-slate-500 hover:text-slate-700">{t("cancel")}</button>
      </div>
    </form>
  );
}
