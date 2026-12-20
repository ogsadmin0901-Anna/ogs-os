import { getProfile } from "@/actions/profile";
import { ProfileHeaderCard } from "@/components/profile/profile-header-card";
import { ProfileInfoForm } from "@/components/profile/profile-info-form";
import { ChangePasswordCard } from "@/components/profile/change-password-card";
import { LanguageCard } from "@/components/profile/language-card";
import { ThemeCard } from "@/components/profile/theme-card";
import { normalizeUiTheme } from "@/lib/ui-theme-model";
import { DesktopNotifyCard } from "@/components/profile/desktop-notify-card";
import { ConnectedAppsCard } from "@/components/profile/connected-apps-card";
import { NotificationSettingsCard } from "@/components/profile/notification-settings-card";
import { listMcpConnections } from "@/actions/mcp-oauth";
import { getMyNotificationSettings } from "@/actions/notifications";
import { getTranslations } from "next-intl/server";

export default async function ProfilePage() {
  const t = await getTranslations("app.dashboard.profile.page");
  const [profile, connections, notifySettings] = await Promise.all([
    getProfile(),
    listMcpConnections().catch(() => []),
    getMyNotificationSettings().catch((err: unknown) => {
      console.error("[profile] tải cài đặt thông báo thất bại:", err);
      return null;
    }),
  ]);
  if (!profile) return null;

  return (
    <div className="mx-auto max-w-5xl space-y-5 animate-fade-in">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight text-slate-900">{t("hoSoCaNhan")}</h1>
        <p className="mt-0.5 text-[13px] text-slate-500">{t("anhDaiDienThongTin")}</p>
      </div>
      <ProfileHeaderCard profile={profile} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <ProfileInfoForm profile={profile} />
        <ChangePasswordCard />
      </div>
      <LanguageCard />
      {/* Theme theo tài khoản (OGS-184) — cạnh Ngôn ngữ. */}
      <ThemeCard initial={normalizeUiTheme(profile.uiTheme)} />
      <DesktopNotifyCard userId={profile.id} />
      <NotificationSettingsCard initial={notifySettings} />
      <ConnectedAppsCard initial={connections} />
    </div>
  );
}
