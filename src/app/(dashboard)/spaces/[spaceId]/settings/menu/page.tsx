import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { getSpaceAccess } from "@/lib/authz";
import { isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { arrangeSpaceMenu, baseSpaceMenu, parseSpaceMenuConfig } from "@/lib/space-menu-model";
import { SpaceMenuSettings } from "@/components/spaces/space-menu-settings";

// Cài đặt space → Menu (OGS-1): thứ tự + ẩn / hiện các mục trên thanh menu, chung cho mọi thành viên.
// Chỉ quản trị space (cùng quyền General / Layout — "space.manage") xem và lưu; server action tự kiểm lại.

export default async function SpaceMenuSettingsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const access = await getSpaceAccess(session, spaceId).catch(() => null);
  if (!access) notFound();

  const header = (
    <div>
      <h1 className="text-[20px] font-bold text-slate-900">Menu</h1>
      <p className="mt-1 text-[13px] text-slate-500">
        Chọn mục nào hiện trên thanh menu của space và xếp thứ tự. Áp dụng cho mọi thành viên. Mục bị ẩn vẫn mở được bằng đường link.
      </p>
    </div>
  );

  if (!access.canManage) {
    return (
      <div className="max-w-3xl space-y-4">
        {header}
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-6 text-[13px] text-slate-600">
          Chỉ quản trị space (Owner, vai trò có quyền Quản trị space hoặc Admin) mới xem và chỉnh được menu của space.
        </div>
      </div>
    );
  }

  const space = await db.space.findUnique({ where: { id: access.spaceId }, select: { key: true, type: true, menuConfig: true } });
  if (!space) notFound();
  // Chỉ liệt kê mục loại space này có (luật loại space chạy trước cấu hình).
  const base = baseSpaceMenu(space.type, isFeedbackBoardSpaceKey(space.key));
  const toRows = (items: ReturnType<typeof arrangeSpaceMenu>) => items.map(({ code, label, hidden }) => ({ code, label, hidden }));

  return (
    <div className="max-w-3xl space-y-4">
      {header}
      <SpaceMenuSettings
        spaceId={access.spaceId}
        initialItems={toRows(arrangeSpaceMenu(base, parseSpaceMenuConfig(space.menuConfig)))}
        defaultItems={toRows(arrangeSpaceMenu(base, null))}
      />
    </div>
  );
}
