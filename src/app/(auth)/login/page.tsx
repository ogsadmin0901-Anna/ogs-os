"use client";

import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { FORGOT_PASSWORD_PATH } from "@/lib/users/password-reset-model";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { LOGIN_UNAVAILABLE_MESSAGE, loginErrorMessage } from "./login-error-message";
import { BrandMark, useBranding } from "@/components/branding/branding-provider";
import { DEFAULT_LOGO_WIDE } from "@/lib/branding-model";
import { safeNextPath } from "@/lib/mcp/next-path";
import { useTranslations } from "next-intl";

export default function LoginPage() {
  const tLoginErrorMessage = useTranslations("app.auth.login.loginErrorMessage");
  const t = useTranslations("app.auth.login.page");
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Tên + logo theo Cài đặt giao diện (OGS-9) — layout gốc đọc ở server, có cả khi chưa đăng nhập.
  const { appName, logoUrl } = useBranding();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);

    try {
      const result = await signIn("credentials", {
        username: formData.get("username") as string,
        password: formData.get("password") as string,
        redirect: false,
      });
      if (result?.ok && !result.error) {
        // Đang kết nối Claude (connector MCP) → quay lại trang Cho phép; còn lại vào Việc của tôi (OGS-71).
        router.push(safeNextPath(new URLSearchParams(window.location.search).get("next")) ?? MY_WORK_HREF);
        router.refresh();
        return; // giữ "Signing in..." trong lúc chuyển trang
      }
      setError(loginErrorMessage(tLoginErrorMessage, result?.error, result?.code));
    } catch {
      // signIn() ném khi mất mạng / server trả về không phải JSON
      setError(LOGIN_UNAVAILABLE_MESSAGE(tLoginErrorMessage));
    }
    setLoading(false);
  }

  return (
    <div className="animate-fade-in rounded-2xl border border-slate-200 bg-white p-8 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.16)]">
      {/* Logo */}
      <div className="mb-8 flex flex-col items-center">
        {logoUrl ? (
          <BrandMark src={logoUrl} size={64} priority className="mb-3" />
        ) : (
          <Image src={DEFAULT_LOGO_WIDE} alt="" width={960} height={424} priority className="mb-4 h-auto w-52" />
        )}
        <h1 className="text-center text-[20px] font-bold tracking-tight text-slate-900">{appName}</h1>
        <p className="mt-1 text-[13px] font-medium text-slate-500">{t("businessOperatingSystem")}</p>
        <p className="mt-3 text-sm text-slate-500">{t("signInToContinue")}</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="username" className="text-[13px] font-medium text-slate-700">
            {t("username")}
          </Label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </span>
            <Input
              id="username"
              name="username"
              type="text"
              placeholder={t("admin")}
              autoComplete="username"
              required
              className="h-10 rounded-lg border-slate-200 bg-slate-50/50 pl-9 text-sm transition-colors focus:border-blue-500 focus:bg-white focus:ring-blue-500/20"
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="password" className="text-[13px] font-medium text-slate-700">
            {t("password")}
          </Label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 z-10 flex items-center text-slate-400">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0110 0v4" />
              </svg>
            </span>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="current-password"
              required
              className="h-10 rounded-lg border-slate-200 bg-slate-50/50 pl-9 text-sm transition-colors focus:border-blue-500 focus:bg-white focus:ring-blue-500/20"
            />
          </div>
          {/* OGS-236: chưa có gửi email → yêu cầu đi vào Thông báo của Admin / CEO. */}
          <div className="flex justify-end">
            <Link href={FORGOT_PASSWORD_PATH} className="text-[12px] font-medium text-blue-600 hover:text-blue-700 hover:underline">
              {t("forgotPassword")}
            </Link>
          </div>
        </div>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="mt-0.5 shrink-0">
              <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M8 5v3.5M8 10.5h.007" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            {error}
          </div>
        )}
        <Button
          type="submit"
          className="h-10 w-full rounded-lg bg-blue-600 text-sm font-medium text-white shadow-sm transition-all duration-200 hover:bg-blue-700 hover:shadow-md"
          disabled={loading}
        >
          {loading ? t("signingIn") : t("signIn")}
        </Button>
      </form>
    </div>
  );
}
