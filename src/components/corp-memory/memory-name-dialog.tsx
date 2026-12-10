"use client";

import { useState, type FormEvent } from "react";
import { FIELD, MemoryDialog, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./memory-ui";
import { useTranslations } from "next-intl";

// Hộp nhập 1 tên: thêm thư mục con, đổi tên thư mục, đổi tên file.

interface MemoryNameDialogProps {
  title: string;
  label: string;
  initial: string;
  maxLength: number;
  submitLabel: string;
  onClose: () => void;
  /** Ném lỗi → hộp giữ nguyên để sửa (người gọi tự báo lỗi). */
  onSubmit: (name: string) => Promise<void>;
}

export function MemoryNameDialog({ title, label, initial, maxLength, submitLabel, onClose, onSubmit }: MemoryNameDialogProps) {
  const t = useTranslations("components.corpMemory.memoryNameDialog");
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(name);
    } catch {
      setBusy(false);
    }
  }

  return (
    <MemoryDialog
      title={title}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={SECONDARY_BUTTON} onClick={onClose} disabled={busy}>
            {t("huy")}
          </button>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => submit()} disabled={busy || !name.trim()}>
            {busy ? t("dangLuu") : submitLabel}
          </button>
        </>
      }
    >
      <form onSubmit={submit}>
        <label className="block">
          <span className="mb-1 block text-[12px] font-medium text-slate-500">{label}</span>
          <input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} maxLength={maxLength} autoFocus />
        </label>
      </form>
    </MemoryDialog>
  );
}
