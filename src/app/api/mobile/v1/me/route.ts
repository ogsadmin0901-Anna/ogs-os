import { db } from "@/lib/db";
import { mobileRoute } from "@/lib/mobile/api";

// GET /api/mobile/v1/me — người đang đăng nhập trên app (app gọi lúc mở để biết token còn dùng được không; 401 → về màn đăng nhập).
export const dynamic = "force-dynamic";

export const GET = mobileRoute(async ({ session }) =>
  db.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true, username: true, avatarUrl: true } }),
);
