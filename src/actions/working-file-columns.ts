"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { readValues } from "@/lib/crm/customer-working-link-server";
import {
  COLUMN_MAX,
  WORKING_LINK_COLUMN_MSG,
  canHideColumn,
  convertColumnValues,
  isConfigId,
  isLockedColumn,
  isValidColumnOrder,
  parseColumnDraft,
  type WorkingLinkColumnDraft,
} from "@/lib/crm/customer-working-link-column-model";
import { loadWorkingFileColumns, requireWorkingFileActor } from "@/lib/working-files/working-file-server";
import { WORKING_FILE_AREA_DB, WORKING_FILE_MSG, WORKING_FILE_PATH, isWorkingFileArea, type WorkingFileArea } from "@/lib/working-files/working-file-model";

// OGS-302 — sửa CỘT của bảng Working File (Tài chính / Nhân sự) như Notion: thêm cột, đổi tên / kiểu, sửa lựa chọn, ẩn / hiện, đổi thứ tự,
// xoá cột. Cấu hình RIÊNG từng khu. Ai thấy tab thì sửa được (CEO, vai gộp Tài chính & Nhân sự — PO chốt Q4); kiểm ở máy chủ mỗi lượt
// TRƯỚC khi đọc / ghi. Luật cột dùng chung customer-working-link-column-model.ts: Name, URL, Status không xoá / đổi kiểu; Name không ẩn;
// lựa chọn Active / Closed không xoá.

/**
 * Người gọi có quyền Working File + khu hợp lệ. OGS-396 (FIN Studio V4, PO chốt Q4): cấu trúc cột của khu Tài chính (thêm / đổi tên / xoá /
 * ẩn chung / thứ tự) chỉ CEO — người khác chỉ bật / tắt cột cho riêng mình (fin-working-files.ts). OGS-424: khu Nhân sự theo cùng template
 * FIN — cấu trúc cột chỉ CEO; người khác bật / tắt cột riêng (people-working-files.ts).
 */
async function assertConfigure(area: unknown): Promise<WorkingFileArea> {
  const session = await requireAuth();
  const actor = await requireWorkingFileActor(session);
  if (!isWorkingFileArea(area)) throw new ActionError(WORKING_FILE_MSG.notFound);
  if (area === "finance" && !actor.isCeo) throw new ActionError(WORKING_FILE_MSG.columnsCeoOnly);
  if (area === "hr" && !actor.isCeo) throw new ActionError(WORKING_FILE_MSG.columnsCeoOnlyHr);
  return area;
}

async function findColumn(area: WorkingFileArea, columnId: unknown) {
  if (!isConfigId(columnId)) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnNotFound);
  const columns = await loadWorkingFileColumns(area);
  const column = columns.find((c) => c.id === columnId);
  if (!column) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnNotFound);
  return { columns, column };
}

const newOptionId = () => `o_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
const revalidate = (area: WorkingFileArea) => revalidatePath(WORKING_FILE_PATH[area]);

/** Thêm cột (cuối bảng). */
export async function createWorkingFileColumn(area: WorkingFileArea, draft: WorkingLinkColumnDraft): Promise<{ id: string }> {
  const a = await assertConfigure(area);
  const columns = await loadWorkingFileColumns(a);
  if (columns.length >= COLUMN_MAX) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnLimit);
  const parsed = parseColumnDraft(draft, null, columns);
  if ("error" in parsed) throw new ActionError(parsed.error);
  const position = columns.reduce((m, c) => Math.max(m, c.position), -1) + 1;
  const created = await db.officeWorkingFileColumn.create({
    data: {
      area: WORKING_FILE_AREA_DB[a],
      name: parsed.value.name,
      type: parsed.value.type,
      position,
      options: parsed.value.options as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  revalidate(a);
  return { id: created.id };
}

/** Đổi tên / kiểu / lựa chọn của 1 cột. Đổi kiểu → chuyển giá trị cũ của mọi link trong khu (convertColumnValues). */
export async function updateWorkingFileColumn(area: WorkingFileArea, columnId: string, draft: WorkingLinkColumnDraft): Promise<void> {
  const a = await assertConfigure(area);
  const { columns, column } = await findColumn(a, columnId);
  const parsed = parseColumnDraft(draft, column, columns);
  if ("error" in parsed) throw new ActionError(parsed.error);
  const { name, type } = parsed.value;
  // OGS-424: Type của Nhân sự quyết định quyền xem file lương / hồ sơ — không đổi kiểu (đổi kiểu sẽ chuyển / xoá giá trị Type đã lưu).
  if (a === "hr" && column.key === "type" && type !== column.type) throw new ActionError(WORKING_FILE_MSG.typeLockedHr);
  await db.$transaction(async (tx) => {
    let options = parsed.value.options;
    if (type !== column.type && column.key !== "name" && column.key !== "url") {
      const withValue = await tx.$queryRaw<{ id: string; values: unknown }[]>`
        SELECT "id", "values" FROM "office_working_file"
        WHERE "area" = ${WORKING_FILE_AREA_DB[a]}::"OfficeWorkingFileArea" AND ("values" -> ${column.id}::text) IS NOT NULL`;
      const converted = convertColumnValues(
        withValue.map((r) => readValues(r.values)[column.id]),
        { type: column.type, options: column.options },
        { type, options },
        newOptionId,
      );
      options = converted.options;
      for (let i = 0; i < withValue.length; i++) {
        const values = { ...readValues(withValue[i].values) };
        const v = converted.values[i];
        if (v === undefined || v === null) delete values[column.id];
        else values[column.id] = v;
        await tx.officeWorkingFile.update({ where: { id: withValue[i].id }, data: { values: values as Prisma.InputJsonValue } });
      }
    }
    await tx.officeWorkingFileColumn.update({
      where: { id: column.id },
      data: { name, type, options: options as unknown as Prisma.InputJsonValue },
    });
  });
  revalidate(a);
}

/** Ẩn / hiện cột trên bảng (form Thêm / Sửa vẫn có ô của cột ẩn). Name không ẩn được. */
export async function setWorkingFileColumnHidden(area: WorkingFileArea, columnId: string, hidden: boolean): Promise<void> {
  const a = await assertConfigure(area);
  const { column } = await findColumn(a, columnId);
  if (hidden === true && !canHideColumn(column)) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnCannotHide);
  await db.officeWorkingFileColumn.update({ where: { id: column.id }, data: { hidden: hidden === true } });
  revalidate(a);
}

/** Đổi thứ tự cột: `ids` = mọi id cột của khu theo thứ tự mới. */
export async function reorderWorkingFileColumns(area: WorkingFileArea, ids: string[]): Promise<void> {
  const a = await assertConfigure(area);
  const columns = await loadWorkingFileColumns(a);
  if (!isValidColumnOrder(ids, columns)) throw new ActionError(WORKING_LINK_COLUMN_MSG.orderInvalid);
  await db.$transaction(ids.map((id, position) => db.officeWorkingFileColumn.update({ where: { id }, data: { position } })));
  revalidate(a);
}

/** Xoá cột + giá trị của cột đó ở mọi link trong khu. Cột hệ thống (Name, URL, Status) không xoá được. */
export async function deleteWorkingFileColumn(area: WorkingFileArea, columnId: string): Promise<void> {
  const a = await assertConfigure(area);
  const { column } = await findColumn(a, columnId);
  if (isLockedColumn(column)) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnLocked);
  // OGS-396: Type là trường bắt buộc của Working File Tài chính — không xoá được (đổi tên / sửa lựa chọn vẫn được).
  if (a === "finance" && column.key === "type") throw new ActionError(WORKING_FILE_MSG.typeLocked);
  // OGS-424: Type của Nhân sự (quyền xem file lương / hồ sơ) cũng không xoá được.
  if (a === "hr" && column.key === "type") throw new ActionError(WORKING_FILE_MSG.typeLockedHr);
  // OGS-431: cột Brand (kiểu BRAND) của Tài chính cũng không xoá được (đổi tên được).
  if (column.type === "BRAND") throw new ActionError(WORKING_FILE_MSG.brandLocked);
  const dbArea = WORKING_FILE_AREA_DB[a];
  await db.$transaction([
    db.officeWorkingFileColumn.delete({ where: { id: column.id } }),
    db.$executeRaw`UPDATE "office_working_file" SET "values" = "values" - ${column.id}::text
      WHERE "area" = ${dbArea}::"OfficeWorkingFileArea" AND ("values" -> ${column.id}::text) IS NOT NULL`,
  ]);
  revalidate(a);
}
