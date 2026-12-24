"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { resetUserPassword } from "@/actions/users";
import { actionErrorMessage } from "@/lib/action-error";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/users/password-reset-model";

/** Người được đặt lại mật khẩu (tài khoản đăng nhập). */
export interface ResetPasswordTarget {
  userId: string;
  name: string;
  username: string;
}

/**
 * Hộp "Đặt lại mật khẩu" (OGS-236) — dùng chung ở /users và bước 5 Sửa hồ sơ Nhân sự. Admin / CEO gõ mật khẩu tạm 2 lần; lưu xong chỉ
 * báo đã đặt, KHÔNG hiện lại mật khẩu. Máy chủ (resetUserPassword) tự kiểm quyền users.edit.
 */
export function ResetPasswordDialog({
  target,
  onClose,
  onDone,
}: {
  /** null = đóng. */
  target: ResetPasswordTarget | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const t = useTranslations("components.users.resetPasswordDialog");
  const id = useId();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const open = target !== null;
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });
  const mismatch = confirm.length > 0 && password !== confirm;
  const canSubmit = password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX && password === confirm && !saving;

  // Mở lại hộp → ô trống (không giữ mật khẩu cũ trong bộ nhớ trang).
  useEffect(() => {
    if (!open) return;
    setPassword("");
    setConfirm("");
  }, [open, target?.userId]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!saving) onClose();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [open, saving, onClose]);

  if (!target) return null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!target || !canSubmit) return;
    setSaving(true);
    try {
      await resetUserPassword(target.userId, password);
      toast.success(t("saved"));
      setPassword("");
      setConfirm("");
      onDone?.();
      onClose();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("failed")));
    } finally {
      setSaving(false);
    }
  }

  const label = "block text-[13px] font-medium text-slate-700";
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30" onClick={saving ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
        className="relative w-[min(92vw,420px)] rounded-xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <h2 id={`${id}-title`} className="text-[16px] font-semibold text-slate-900">{t("title")}</h2>
        <p id={`${id}-desc`} className="mt-1 text-[13px] leading-relaxed text-slate-500">
          {t("description", { name: target.name, username: target.username })}
        </p>
        <form onSubmit={onSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-password`} className={label}>{t("tempPassword")}</label>
            <PasswordInput
              id={`${id}-password`}
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              maxLength={PASSWORD_MAX}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10"
            />
            <p className="text-[12px] text-slate-400">{t("minLength", { min: PASSWORD_MIN })}</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-confirm`} className={label}>{t("confirmPassword")}</label>
            <PasswordInput
              id={`${id}-confirm`}
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={mismatch || undefined}
              aria-describedby={mismatch ? `${id}-mismatch` : undefined}
              className="h-10"
            />
            {mismatch && <p id={`${id}-mismatch`} role="alert" className="text-[12px] text-red-600">{t("mismatch")}</p>}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>{t("cancel")}</Button>
            <Button type="submit" size="sm" disabled={!canSubmit} aria-busy={saving || undefined} className="bg-blue-600 text-white hover:bg-blue-700">
              {saving ? t("saving") : t("save")}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
