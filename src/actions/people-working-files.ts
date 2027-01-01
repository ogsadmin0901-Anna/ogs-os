"use server";

import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { loadWorkingFileColumns, requireWorkingFileActor } from "@/lib/working-files/working-file-server";
import { WORKING_FILE_AREA_DB, WORKING_FILE_MSG } from "@/lib/working-files/working-file-model";
import { cleanFinColumnPref } from "@/lib/working-files/fin-working-file-model";

// OGS-424 — "Sửa cột" của tab Working File Nhân sự (People Studio, template FIN): bật / tắt cột RIÊNG người gọi (không đụng người khác, không
// đụng dữ liệu cột / link). Kiểm quyền Working File ở máy chủ mỗi lượt TRƯỚC khi đọc / ghi. Cấu trúc cột (cả khu): working-file-columns.ts — chỉ CEO.

/** Lưu các cột đang bật của người gọi (`ids` = id cột, mọi id phải thuộc khu Nhân sự). `null` = Khôi phục mặc định (xoá lựa chọn đã lưu). */
export async function savePeopleWorkingFileColumns(ids: string[] | null): Promise<void> {
  const session = await requireAuth();
  const actor = await requireWorkingFileActor(session);
  const key = { userId_area: { userId: actor.userId, area: WORKING_FILE_AREA_DB.hr } };
  if (ids === null) {
    await db.officeWorkingFileColumnPref.deleteMany({ where: key.userId_area });
    return;
  }
  const clean = cleanFinColumnPref(ids, await loadWorkingFileColumns("hr"));
  if (!clean) throw new ActionError(WORKING_FILE_MSG.columnPrefInvalid);
  const visible = clean as unknown as Prisma.InputJsonValue;
  await db.officeWorkingFileColumnPref.upsert({
    where: key,
    create: { userId: actor.userId, area: WORKING_FILE_AREA_DB.hr, visible },
    update: { visible },
  });
}
