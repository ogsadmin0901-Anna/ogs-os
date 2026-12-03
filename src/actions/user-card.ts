"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";

// Thẻ hồ sơ người dùng (popup khi bấm vào avatar / tên ở mọi nơi). Danh bạ nội bộ: mọi người đã đăng nhập xem được
// thông tin liên hệ công việc của đồng nghiệp (tên, chức danh, SĐT, email liên hệ, vai trò). KHÔNG trả tên đăng nhập
// (lộ nửa thông tin đăng nhập) hay quyền chi tiết.

/** Trong cửa sổ này kể từ heartbeat cuối → "Đang hoạt động" (khớp getOnlineUsers trong chat). */
const ONLINE_WINDOW_MS = 5 * 60 * 1000;

export interface UserCard {
  id: string;
  name: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  email: string | null;
  /** Vai trò toàn app (trang Roles), theo thứ tự tên. */
  roles: string[];
  online: boolean;
  /** ISO — lần hoạt động cuối (null = chưa từng). */
  lastSeen: string | null;
  locked: boolean;
  isSelf: boolean;
}

export async function getUserCard(userId: string): Promise<UserCard> {
  const session = await requireAuth();
  const id = assertId(userId, "Mã người dùng");
  const user = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      avatarUrl: true,
      jobTitle: true,
      phone: true,
      contactEmail: true,
      lastSeen: true,
      locked: true,
      roleAssignments: { select: { role: { select: { name: true } } } },
    },
  });
  if (!user) throw new ActionError("Không tìm thấy người dùng");
  return {
    id: user.id,
    name: user.name,
    avatarUrl: user.avatarUrl,
    jobTitle: user.jobTitle,
    phone: user.phone,
    email: user.contactEmail,
    roles: user.roleAssignments.map((a) => a.role.name).sort((a, b) => a.localeCompare(b, "vi")),
    online: !user.locked && !!user.lastSeen && Date.now() - user.lastSeen.getTime() < ONLINE_WINDOW_MS,
    lastSeen: user.lastSeen?.toISOString() ?? null,
    locked: user.locked,
    isSelf: user.id === session.user.id,
  };
}
