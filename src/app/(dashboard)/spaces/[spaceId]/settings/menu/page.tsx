import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { getSpaceConfigAccess } from "@/lib/authz";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { arrangeSpaceMenu, effectiveSpaceMenuConfig, hasFixedSpaceMenuOrder, parseSpaceMenuConfig, spaceFrameMenu } from "@/lib/space-menu-model";
import { SpaceMenuSettings } from "@/components/spaces/space-menu-settings";
import { getTranslations } from "next-intl/server";

// Cài đặt space → Menu (OGS-1): thứ tự + ẩn / hiện các mục trên thanh menu, chung cho mọi thành viên.
// Chỉ quản trị space (cùng quyền General / Layout — "space.manage") xem và lưu; server action tự kiểm lại.

export default async function SpaceMenuSettingsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.menu.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  const access = await getSpaceConfigAccess(session, spaceId).catch(() => null);
  if (!access) notFound();

  const header = (
    <div>
      <h1 className="text-[20px] font-bold text-slate-900">{t("menu")}</h1>
      <p className="mt-1 text-[13px] text-slate-500">
        {t("chonMucNaoHienTren")}
      </p>
    </div>
  );

  if (!access.canManage) {
    return (
      <div className="max-w-3xl space-y-4">
        {header}
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-6 text-[13px] text-slate-600">
          {t("chiQuanTriSpaceOwner")}
        </div>
      </div>
    );
  }

  const space = await db.space.findUnique({ where: { id: access.spaceId }, select: { key: true, type: true, menuConfig: true } });
  if (!space) notFound();
  // Chỉ liệt kê mục loại space này có (luật loại space chạy trước cấu hình). OGS-381: theo khung của space (FIN không có tab, space CRM
  // khác Clients không có tab CRM) — cùng bộ tab với thanh tab ở layout space.
  const base = spaceFrameMenu(space, isFeedbackBoardSpaceKey(space.key));
  const toRows = (items: ReturnType<typeof arrangeSpaceMenu>) => items.map(({ code, label, hidden }) => ({ code, label, hidden }));

  return (
    <div className="max-w-3xl space-y-4">
      {header}
      <SpaceMenuSettings
        spaceId={access.spaceId}
        // OGS-284: space loại Dự án giữ thứ tự tab cố định — chỉ ẩn / hiện theo cấu hình.
        initialItems={toRows(arrangeSpaceMenu(base, effectiveSpaceMenuConfig(space.type, parseSpaceMenuConfig(space.menuConfig))))}
        defaultItems={toRows(arrangeSpaceMenu(base, null))}
        fixedOrder={hasFixedSpaceMenuOrder(space.type)}
      />
    </div>
  );
}
