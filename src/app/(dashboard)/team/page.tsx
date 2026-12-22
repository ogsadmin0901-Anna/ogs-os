import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/require-auth";
import { v63RoleOf } from "@/lib/rbac/forbidden";
import { canOpenMyTeam } from "@/lib/app-shell/v63-frame-model";
import { PageBanner } from "@/components/os/os-ui";
import { UnderConstruction } from "@/components/os/under-construction";

// Team của tôi (OGS-214) — mục thêm của Commercial Manager trong menu Account. Chỉ xem, không có nút sửa. Lượt này chỉ có khung
// "Đang xây dựng": định nghĩa "team" và "khách team phụ trách" chưa chốt (spec G4). Vai khác mở link → màn Không có quyền (403).
export const dynamic = "force-dynamic";

export default async function MyTeamPage() {
  const session = await requireAuth();
  if (!canOpenMyTeam(await v63RoleOf(session.user.id))) forbidden();
  const t = await getTranslations("app.dashboard.team.page");
  return (
    <div data-page="my-team">
      <PageBanner title={t("title")} />
      <UnderConstruction title={t("noiDung")} tab />
    </div>
  );
}
