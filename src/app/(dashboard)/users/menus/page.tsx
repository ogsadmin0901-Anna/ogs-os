import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getMyPermissions } from "@/actions/roles";
import { sanitizeLayout } from "@/lib/menu/menu-layout";
import { MenuProfilesAdmin } from "@/components/menu/menu-profiles-admin";

// Cấu hình Left Menu (QMSDEV-14, docs/specs/left-menu.md): profile menu + người theo profile. Cần "menus.manage".
export default async function MenuProfilesPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const perms = await getMyPermissions();
  if (!perms.includes("menus.manage")) redirect("/calendar");

  const [profiles, users, personal] = await Promise.all([
    db.menuProfile.findMany({
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
      select: { id: true, name: true, description: true, items: true, isDefault: true, locked: true, members: { select: { id: true } } },
    }),
    db.user.findMany({ where: { locked: false }, orderBy: { name: "asc" }, select: { id: true, name: true, avatarUrl: true, menuProfileId: true } }),
    db.userMenu.findMany({ select: { userId: true } }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Left Menu</h1>
        <p className="text-gray-500">Tạo profile menu cho từng nhóm người: thứ tự, nhóm, icon, link thêm. Người dùng vẫn tự sắp xếp được, trừ khi profile bị khoá.</p>
      </div>
      <MenuProfilesAdmin
        profiles={profiles.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          isDefault: p.isDefault,
          locked: p.locked,
          items: sanitizeLayout(p.items),
          memberIds: p.members.map((m) => m.id),
        }))}
        users={users}
        personalUserIds={personal.map((p) => p.userId)}
      />
    </div>
  );
}
