import "server-only";
import { db } from "@/lib/db";
import { pickLayout, type MenuLayout, type MenuSource } from "@/lib/menu/menu-layout";

// Đọc bố cục Left Menu của 1 người (QMSDEV-14). Server-only, KHÔNG "use server" (không thành endpoint).

export interface MyMenu {
  layout: MenuLayout;
  source: MenuSource;
  /** Profile đang áp dụng bị khoá → người dùng không tự sửa. */
  locked: boolean;
  profileName: string | null;
}

const PROFILE_SELECT = { name: true, items: true, locked: true } as const;

export async function loadMyMenu(userId: string): Promise<MyMenu> {
  const [user, personal, defaultProfile] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { menuProfile: { select: PROFILE_SELECT } } }),
    db.userMenu.findUnique({ where: { userId }, select: { items: true } }),
    db.menuProfile.findFirst({ where: { isDefault: true }, select: PROFILE_SELECT }),
  ]);
  const profile = user?.menuProfile ?? null;
  const picked = pickLayout({ personal: personal?.items ?? null, profile, defaultProfile });
  return { ...picked, profileName: (profile ?? defaultProfile)?.name ?? null };
}
