"use server";

import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { loadWorkingFileColumns, requireWorkingFileActor } from "@/lib/working-files/working-file-server";
import { WORKING_FILE_AREA_DB, WORKING_FILE_MSG } from "@/lib/working-files/working-file-model";
import { cleanFinColumnPref } from "@/lib/working-files/fin-working-file-model";

// OGS-396 — "Sửa cột" của tab Working File Tài chính (FIN Studio V4): bật / tắt cột RIÊNG người gọi (không đụng người khác, không đụng dữ
// liệu cột / link). Kiểm quyền Working File ở máy chủ mỗi lượt TRƯỚC khi đọc / ghi (như mọi action Working File — OGS-302).
// Thêm / đổi tên / xoá cột (cả khu): working-file-columns.ts — khu Tài chính chỉ CEO.

/** Lưu các cột đang bật của người gọi (`ids` = id cột, mọi id phải thuộc khu Tài chính). `null` = Khôi phục mặc định (xoá lựa chọn đã lưu). */
export async function saveFinWorkingFileColumns(ids: string[] | null): Promise<void> {
  const session = await requireAuth();
  const actor = await requireWorkingFileActor(session);
  const key = { userId_area: { userId: actor.userId, area: WORKING_FILE_AREA_DB.finance } };
  if (ids === null) {
    await db.officeWorkingFileColumnPref.deleteMany({ where: key.userId_area });
    return;
  }
  const clean = cleanFinColumnPref(ids, await loadWorkingFileColumns("finance"));
  if (!clean) throw new ActionError(WORKING_FILE_MSG.columnPrefInvalid);
  const visible = clean as unknown as Prisma.InputJsonValue;
  await db.officeWorkingFileColumnPref.upsert({
    where: key,
    create: { userId: actor.userId, area: WORKING_FILE_AREA_DB.finance, visible },
    update: { visible },
  });
}
