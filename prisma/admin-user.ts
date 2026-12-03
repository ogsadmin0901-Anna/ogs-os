import type { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

/**
 * Tạo / đảm bảo 1 user ADMIN — KHÔNG xoá gì (idempotent). Dùng chung cho bootstrap-admin.ts (prod) và seed.ts (dev).
 * User đã tồn tại: chỉ set role=ADMIN + mở khoá, GIỮ NGUYÊN mật khẩu cũ.
 */
export async function ensureAdminUser(
  prisma: PrismaClient,
  username: string,
  password: string,
): Promise<{ username: string; created: boolean }> {
  const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
  const admin = await prisma.user.upsert({
    where: { username },
    update: { role: "ADMIN", locked: false }, // không ghi đè password nếu user đã tồn tại
    create: { name: username, username, password: await hash(password, 12), role: "ADMIN" },
  });
  return { username: admin.username, created: !existing };
}
