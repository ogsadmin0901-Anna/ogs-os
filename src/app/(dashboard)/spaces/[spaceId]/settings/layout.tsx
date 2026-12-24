import Link from "next/link";
import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { SettingsNav } from "@/components/spaces/settings-nav";
import { SpacePermissionsProvider } from "@/components/spaces/space-permissions-context";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { getSpaceConfigAccess, isSpaceConfigAdmin, isSystemAdmin } from "@/lib/authz";
import { SYSTEM_SPACES_HREF, spaceViName } from "@/lib/spaces/space-config-model";

// Cài đặt 1 space — OGS-238: mở từ Hệ thống → Không gian (thanh tab space không còn mục Cài đặt). Chỉ CEO / Admin hệ thống, kể cả không
// là thành viên space; người khác mở thẳng link → màn Không có quyền (403). Đầu trang: "← Danh sách không gian" + tên VI + mã space
// (breadcrumb khung: Hệ thống › Không gian › <tên>). Không có thanh tab việc của space (SpaceTabNav tự ẩn ở đường dẫn này).
// Server action cấu hình vẫn tự kiểm (requireSpaceManager / assertSpaceConfigAccess); quyền xem việc giữ nguyên.

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ spaceId: string }>;
}) {
  const [{ spaceId }, session, t] = await Promise.all([params, requireAuth(), getTranslations("components.spaces.settingsNav")]);
  if (!(await isSpaceConfigAdmin(session))) forbidden();
  const access = await getSpaceConfigAccess(session, spaceId).catch(() => null);
  const space = access ? await db.space.findUnique({ where: { id: access.spaceId }, select: { name: true, key: true, type: true } }) : null;

  const back = (
    <Link
      href={SYSTEM_SPACES_HREF}
      className="inline-flex min-h-9 items-center gap-1 rounded-md text-[13px] font-medium text-slate-600 transition-colors hover:text-slate-900"
    >
      <ArrowLeft size={14} aria-hidden />
      {t("danhSachKhongGian")}
    </Link>
  );

  if (!access || !space) {
    return (
      <div className="space-y-3" data-space-settings-missing>
        {back}
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-600">{t("khongTimThayKhongGian")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-space-settings={space.key}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {back}
        <span aria-hidden className="h-4 w-px bg-slate-200" />
        <h2 className="text-[15px] font-semibold text-slate-900">{spaceViName(space)}</h2>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600" title={t("maKhongGian")}>
          {space.key}
        </span>
      </div>
      <div className="flex flex-col gap-3 md:flex-row md:gap-4">
        <SettingsNav spaceId={spaceId} spaceType={space.type} isAdmin={isSystemAdmin(session)} />
        <div className="flex-1 min-w-0">
          <SpacePermissionsProvider spaceId={spaceId} userId={session.user.id} permissions={access.permissions}>
            {children}
          </SpacePermissionsProvider>
        </div>
      </div>
    </div>
  );
}
