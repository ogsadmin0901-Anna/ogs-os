"use client";

import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { FIELD_INPUT_CLASS } from "@/components/profile/profile-types";
import { changePassword } from "@/actions/profile";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

const MIN_PASSWORD = 6;

/**
 * Thẻ "Đổi mật khẩu" của trang hồ sơ — dùng lại ở màn buộc đổi mật khẩu /change-password (OGS-236): `onChanged` chạy sau khi đổi xong
 * (vd vào OS), `description` thay dòng mô tả dưới tiêu đề.
 */
export function ChangePasswordCard({ onChanged, description }: { onChanged?: () => void; description?: string } = {}) {
  const t = useTranslations("components.profile.changePasswordCard");
  const id = useId();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const mismatch = confirm.length > 0 && next !== confirm;
  const canSubmit = current.length > 0 && next.length >= MIN_PASSWORD && next === confirm && !saving;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    try {
      await changePassword({ currentPassword: current, newPassword: next });
      toast.success(t("daDoiMatKhau"));
      setCurrent("");
      setNext("");
      setConfirm("");
      onChanged?.();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDoiDuocMatKhau")));
    } finally {
      setSaving(false);
    }
  }

  const label = "block text-[12px] font-medium text-slate-600";
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200/60 bg-white">
      <header className="border-b border-slate-100 px-5 py-3.5">
        <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("doiMatKhau")}</h2>
        {description && <p className="mt-0.5 text-[12px] text-slate-500">{description}</p>}
        <p className="mt-0.5 text-[12px] text-slate-500">{t("toiThieuKyTu", { MIN_PASSWORD })}</p>
      </header>
      <form onSubmit={onSubmit} className="space-y-4 px-5 py-5">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-current`} className={label}>{t("matKhauHienTai")}</label>
          <PasswordInput id={`${id}-current`} autoComplete="current-password" value={current}
            onChange={(e) => setCurrent(e.target.value)} className={FIELD_INPUT_CLASS} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-new`} className={label}>{t("matKhauMoi")}</label>
          <PasswordInput id={`${id}-new`} autoComplete="new-password" minLength={MIN_PASSWORD} value={next}
            onChange={(e) => setNext(e.target.value)} className={FIELD_INPUT_CLASS} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-confirm`} className={label}>{t("nhapLaiMatKhauMoi")}</label>
          <PasswordInput id={`${id}-confirm`} autoComplete="new-password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} aria-invalid={mismatch || undefined}
            aria-describedby={mismatch ? `${id}-mismatch` : undefined} className={FIELD_INPUT_CLASS} />
          {mismatch && <p id={`${id}-mismatch`} role="alert" className="text-[12px] text-red-600">{t("matKhauNhapLaiKhong")}</p>}
        </div>
        <Button type="submit" size="sm" disabled={!canSubmit} aria-busy={saving || undefined}
          className="w-full bg-slate-900 text-white hover:bg-slate-800">
          {saving ? t("dangDoi") : t("doiMatKhau")}
        </Button>
      </form>
    </section>
  );
}
