"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { humanUserWhere } from "@/lib/system-users";

// Danh mục dùng chung cho picker (sản phẩm, người dùng) — server action là endpoint public nên phải đăng nhập.

export async function getProducts() {
  await requireAuth();
  return db.product.findMany({
    orderBy: { name: "asc" },
  });
}

/** Người chọn được (PIC, người phụ trách, người nhận…) — không gồm tài khoản hệ thống (admin, src/lib/system-users.ts). */
export async function getUsers() {
  await requireAuth();
  return db.user.findMany({
    where: humanUserWhere(),
    select: { id: true, name: true, avatarUrl: true },
    orderBy: { name: "asc" },
  });
}
