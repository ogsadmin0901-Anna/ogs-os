import { getProfile } from "@/actions/profile";
import { ProfileHeaderCard } from "@/components/profile/profile-header-card";
import { ProfileInfoForm } from "@/components/profile/profile-info-form";
import { ChangePasswordCard } from "@/components/profile/change-password-card";
import { LanguageCard } from "@/components/profile/language-card";
import { DesktopNotifyCard } from "@/components/profile/desktop-notify-card";
import { ConnectedAppsCard } from "@/components/profile/connected-apps-card";
import { listMcpConnections } from "@/actions/mcp-oauth";
import { getTranslations } from "next-intl/server";

export default async function ProfilePage() {
  const t = await getTranslations("app.dashboard.profile.page");
  const [profile, connections] = await Promise.all([getProfile(), listMcpConnections().catch(() => [])]);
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
      <DesktopNotifyCard userId={profile.id} />
      <ConnectedAppsCard initial={connections} />
    </div>
  );
}
