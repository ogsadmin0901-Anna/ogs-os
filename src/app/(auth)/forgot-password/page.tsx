"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset } from "@/actions/password-reset";
import { FORGOT_IDENTIFIER_MAX } from "@/lib/users/password-reset-model";

// Quên mật khẩu (OGS-236 — phương án dự phòng khi chưa gửi được email): gửi tên đăng nhập hoặc email công việc → yêu cầu tới Thông báo
// của Admin / CEO. Sau khi gửi LUÔN hiện cùng một câu (kể cả lỗi mạng) — không cho biết tài khoản có tồn tại hay không.
export default function ForgotPasswordPage() {
  const t = useTranslations("app.auth.forgotPassword");
  const [identifier, setIdentifier] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!identifier.trim() || sending) return;
    setSending(true);
    try {
      await requestPasswordReset(identifier);
    } catch {
      // Cố ý không báo lỗi riêng: câu báo giống hệt nhau trong mọi trường hợp.
    }
    setSending(false);
    setSent(true);
  }

  return (
    <div className="animate-fade-in rounded-2xl border border-slate-200 bg-white p-8 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.16)]">
      <h1 className="text-center text-[20px] font-bold tracking-tight text-slate-900">{t("title")}</h1>
      {sent ? (
        <div className="mt-5 space-y-5">
          <p role="status" className="rounded-lg bg-blue-50 px-3 py-3 text-[13px] leading-relaxed text-blue-800">
            {t("sentMessage")}
          </p>
          <Link href="/login" className="block text-center text-[13px] font-medium text-blue-600 hover:text-blue-700 hover:underline">
            {t("backToLogin")}
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-2 text-center text-[13px] text-slate-500">{t("intro")}</p>
          <form onSubmit={onSubmit} className="mt-6 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="identifier" className="text-[13px] font-medium text-slate-700">{t("identifier")}</Label>
              <Input
                id="identifier"
                name="identifier"
                type="text"
                autoComplete="username"
                required
                maxLength={FORGOT_IDENTIFIER_MAX}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="h-10 rounded-lg border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white focus:ring-blue-500/20"
              />
            </div>
            <Button
              type="submit"
              disabled={sending || !identifier.trim()}
              aria-busy={sending || undefined}
              className="h-10 w-full rounded-lg bg-blue-600 text-sm font-medium text-white shadow-sm hover:bg-blue-700"
            >
              {sending ? t("sending") : t("send")}
            </Button>
            <Link href="/login" className="block text-center text-[13px] font-medium text-slate-500 hover:text-slate-800 hover:underline">
              {t("backToLogin")}
            </Link>
          </form>
        </>
      )}
    </div>
  );
}
