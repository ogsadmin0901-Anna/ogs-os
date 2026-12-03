"use server";

/**
 * Cấu hình menu của space (OGS-1): thứ tự + mục ẩn, chung cho mọi thành viên. Chỉ quản trị space ("space.manage" —
 * Owner, vai trò có "Quản trị space", ADMIN — cùng quyền với General / Layout) được lưu.
 * File "use server": MỌI export là endpoint POST public → tự kiểm quyền. Logic thuần: @/lib/space-menu-model.
 */

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireSpaceManager } from "@/lib/space-access";
import { assertId } from "@/lib/authz";
import { ActionError } from "@/lib/action-error";
import { validateSpaceMenuConfigInput, type SpaceMenuConfig } from "@/lib/space-menu-model";

/** Lưu cấu hình menu của space. Mã mục lạ / ẩn Settings → ActionError. */
export async function updateSpaceMenu(spaceId: string, input: SpaceMenuConfig): Promise<SpaceMenuConfig> {
  await requireSpaceManager(spaceId);
  const id = assertId(spaceId, "spaceId");
  const result = validateSpaceMenuConfigInput(input);
  if (!result.ok) throw new ActionError(result.error);
  await db.space.update({
    where: { id },
    data: { menuConfig: { order: result.config.order, hidden: result.config.hidden } },
  });
  // Thanh menu nằm ở layout /spaces/[spaceId] → làm mới cả layout cho mọi trang của space.
  revalidatePath(`/spaces/${id}`, "layout");
  return result.config;
}
