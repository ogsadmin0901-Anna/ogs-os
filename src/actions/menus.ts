"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { requirePermission } from "@/lib/rbac/require";
import { parseInput } from "@/lib/validations/goal";
import { loadMyMenu } from "@/lib/menu/menu-server";
import { isSafeStoredLink, menuLayoutSchema, sanitizeLayout, type MenuLayout } from "@/lib/menu/menu-layout";

// Left Menu tuỳ chỉnh (QMSDEV-14, docs/specs/left-menu.md).
// - Menu cá nhân: ai đăng nhập cũng tự sửa được, trừ khi profile đang áp dụng bị khoá.
// - Profile: "menus.manage" (admin luôn pass). Gán người = đặt user.menuProfileId (mỗi người tối đa 1 profile).
// Quyền xem trang KHÔNG nằm ở đây: sidebar vẫn lọc mục built-in theo `*.view` lúc render.

const PROFILE_NOT_FOUND = "Profile menu không tồn tại";
const idSchema = z.string().min(1).max(40);

/** Kiểm tra + làm sạch bố cục client gửi lên (link nguy hiểm → lỗi rõ ràng thay vì lặng lẽ bỏ). */
function parseLayout(input: unknown): MenuLayout {
  const layout = parseInput(menuLayoutSchema, input);
  for (const s of layout) {
    for (const it of s.items) {
      if (it.kind === "link" && !isSafeStoredLink(it.url)) throw new ActionError(`Link không hợp lệ: ${it.label}`);
    }
  }
  return sanitizeLayout(layout);
}

const asJson = (layout: MenuLayout) => layout as unknown as Prisma.InputJsonValue;
const revalidateMenu = () => revalidatePath("/", "layout");

// ========== Menu cá nhân ==========

export async function saveMyMenu(input: unknown): Promise<{ ok: true }> {
  const session = await requireAuth();
  const current = await loadMyMenu(session.user.id);
  if (current.locked) throw new ActionError("Menu của bạn do admin khoá, không tự sửa được");
  const layout = parseLayout(input);
  await db.userMenu.upsert({
    where: { userId: session.user.id },
    create: { userId: session.user.id, items: asJson(layout) },
    update: { items: asJson(layout) },
  });
  revalidateMenu();
  return { ok: true };
}

/** Xoá menu cá nhân → quay về profile được gán / mặc định. */
export async function resetMyMenu(): Promise<{ ok: true }> {
  const session = await requireAuth();
  await db.userMenu.deleteMany({ where: { userId: session.user.id } });
  revalidateMenu();
  return { ok: true };
}

// ========== Profile (admin) ==========

const profileMetaSchema = z.object({
  name: z.string().trim().min(1, "Tên profile bắt buộc").max(100),
  description: z.string().trim().max(300).nullish().transform((v) => v || null),
  locked: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

const createSchema = profileMetaSchema.extend({
  /** Sao chép bố cục từ profile khác; không có → bố cục mặc định. */
  copyFromId: idSchema.nullish(),
});

export async function createMenuProfile(input: unknown): Promise<{ id: string }> {
  const session = await requirePermission("menus.manage");
  const data = parseInput(createSchema, input);
  let items: MenuLayout = sanitizeLayout(null);
  if (data.copyFromId) {
    const src = await db.menuProfile.findUnique({ where: { id: data.copyFromId }, select: { items: true } });
    if (!src) throw new ActionError(PROFILE_NOT_FOUND);
    items = sanitizeLayout(src.items);
  }
  const created = await db.$transaction(async (tx) => {
    if (data.isDefault) await tx.menuProfile.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    return tx.menuProfile.create({
      data: {
        name: data.name,
        description: data.description,
        locked: data.locked ?? false,
        isDefault: data.isDefault ?? false,
        items: asJson(items),
        createdById: session.user.id,
      },
      select: { id: true },
    });
  });
  revalidateMenu();
  return created;
}

const updateSchema = profileMetaSchema.extend({ id: idSchema, items: z.unknown() });

export async function updateMenuProfile(input: unknown): Promise<{ ok: true }> {
  await requirePermission("menus.manage");
  const data = parseInput(updateSchema, input);
  const items = parseLayout(data.items);
  const exists = await db.menuProfile.findUnique({ where: { id: data.id }, select: { id: true } });
  if (!exists) throw new ActionError(PROFILE_NOT_FOUND);
  await db.$transaction(async (tx) => {
    if (data.isDefault) await tx.menuProfile.updateMany({ where: { isDefault: true, NOT: { id: data.id } }, data: { isDefault: false } });
    await tx.menuProfile.update({
      where: { id: data.id },
      data: {
        name: data.name,
        description: data.description,
        locked: data.locked ?? false,
        isDefault: data.isDefault ?? false,
        items: asJson(items),
      },
    });
  });
  revalidateMenu();
  return { ok: true };
}

const membersSchema = z.object({ id: idSchema, userIds: z.array(idSchema).max(2000) });

/**
 * Đặt đúng danh sách người theo profile: người trong list → chuyển sang profile này (rời profile cũ);
 * người đang theo profile này mà không còn trong list → về profile mặc định.
 */
export async function setMenuProfileMembers(input: unknown): Promise<{ ok: true; count: number }> {
  await requirePermission("menus.manage");
  const { id, userIds } = parseInput(membersSchema, input);
  const exists = await db.menuProfile.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw new ActionError(PROFILE_NOT_FOUND);
  const unique = [...new Set(userIds)];
  await db.$transaction([
    db.user.updateMany({ where: { menuProfileId: id, id: { notIn: unique } }, data: { menuProfileId: null } }),
    db.user.updateMany({ where: { id: { in: unique } }, data: { menuProfileId: id } }),
  ]);
  revalidateMenu();
  return { ok: true, count: unique.length };
}

/**
 * "Áp dụng lại cho tất cả": xoá menu cá nhân của người theo profile này (profile mặc định: cả người chưa được gán)
 * → họ thấy đúng bố cục của profile.
 */
export async function reapplyMenuProfile(profileId: unknown): Promise<{ ok: true; count: number }> {
  await requirePermission("menus.manage");
  const id = parseInput(idSchema, profileId);
  const profile = await db.menuProfile.findUnique({ where: { id }, select: { isDefault: true } });
  if (!profile) throw new ActionError(PROFILE_NOT_FOUND);
  const memberWhere: Prisma.UserWhereInput = profile.isDefault ? { OR: [{ menuProfileId: id }, { menuProfileId: null }] } : { menuProfileId: id };
  const res = await db.userMenu.deleteMany({ where: { user: memberWhere } });
  revalidateMenu();
  return { ok: true, count: res.count };
}

export async function deleteMenuProfile(profileId: unknown): Promise<{ ok: true }> {
  await requirePermission("menus.manage");
  const id = parseInput(idSchema, profileId);
  // FK ON DELETE SET NULL → người theo profile này tự về profile mặc định.
  const res = await db.menuProfile.deleteMany({ where: { id } });
  if (res.count === 0) throw new ActionError(PROFILE_NOT_FOUND);
  revalidateMenu();
  return { ok: true };
}
