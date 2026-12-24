"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChangePasswordCard } from "@/components/profile/change-password-card";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";

/** Màn buộc đổi mật khẩu (OGS-236): khung đổi mật khẩu của /profile + nút Đăng xuất. Đổi xong → vào OS. */
export function ChangePasswordScreen({ username, signOutAction }: { username: string; signOutAction: () => Promise<void> }) {
  const t = useTranslations("app.auth.changePassword");
  const router = useRouter();

  return (
    <div className="animate-fade-in space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.16)]">
        <h1 className="text-[18px] font-bold tracking-tight text-slate-900">{t("title")}</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{t("intro")}</p>
        <p className="mt-2 text-[13px] text-slate-600">
          {t("account")} <span className="font-semibold text-slate-900">{username}</span>
        </p>
      </div>
      <ChangePasswordCard
        description={t("currentIsTemp")}
        onChanged={() => {
          router.replace(MY_WORK_HREF);
          router.refresh();
        }}
      />
      <form action={signOutAction} className="text-center">
        <button type="submit" className="text-[13px] font-medium text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline">
          {t("signOut")}
        </button>
      </form>
    </div>
  );
}
