import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/require-auth";
import { v63RoleOf } from "@/lib/rbac/forbidden";
import { canOpenMyTeam } from "@/lib/app-shell/v63-frame-model";
import { PageBanner } from "@/components/os/os-ui";
import { MyTeamView } from "@/components/my-team/my-team-view";

// Team của tôi (OGS-214 khung, OGS-224 nội dung) — mục thêm của Commercial Manager trong menu Account. Chỉ xem: nhân viên có quản lý
// trực tiếp là mình + 3 số Đang làm · Quá hạn · Xong tuần này (luật: src/lib/my-team/my-team-model.ts; dữ liệu: GET /api/team — máy
// chủ kiểm vai lại). Vai khác mở link → màn Không có quyền (403).
export const dynamic = "force-dynamic";

export default async function MyTeamPage() {
  const session = await requireAuth();
  if (!canOpenMyTeam(await v63RoleOf(session.user.id))) forbidden();
  const t = await getTranslations("app.dashboard.team.page");
  return (
    <div data-page="my-team" className="min-w-0">
      <PageBanner title={t("title")} />
      <p className="mb-3 text-[13px] text-os-muted">{t("moTa")}</p>
      <MyTeamView />
    </div>
  );
}
