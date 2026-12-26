"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceAccess } from "@/lib/authz";
import { db } from "@/lib/db";
import { loadWorkingLinkActor, loadWorkingLinkColumns, readValues } from "@/lib/crm/customer-working-link-server";
import {
  COLUMN_MAX,
  WORKING_LINK_COLUMN_MSG,
  canConfigureWorkingLinkColumns,
  canHideColumn,
  convertColumnValues,
  isConfigId,
  isLockedColumn,
  isValidColumnOrder,
  parseColumnDraft,
  type WorkingLinkColumnDraft,
} from "@/lib/crm/customer-working-link-column-model";

// OGS-271 (Anna bổ sung 26/12) — sửa CỘT của bảng Working link như Notion: thêm cột, đổi tên / kiểu, sửa lựa chọn (thêm, đổi tên, đổi màu,
// xoá), ẩn / hiện, đổi thứ tự, xoá cột. Cấu hình DÙNG CHUNG cho mọi khách. Chỉ CEO / Commercial Manager (kiểm ở máy chủ mỗi lượt).
// Luật: customer-working-link-column-model.ts — cột hệ thống (Name, URL, Source, Status) không xoá / đổi kiểu; Name không ẩn; lựa chọn
// Internal / Active / Closed không xoá.

type Session = Awaited<ReturnType<typeof requireAuth>>;

/** Space đang mở đọc được + người gọi sửa được cột. */
async function assertConfigure(session: Session, spaceId: string): Promise<string> {
  const sid = await assertSpaceAccess(session, spaceId, "read");
  const actor = await loadWorkingLinkActor(session);
  if (!canConfigureWorkingLinkColumns(actor)) throw new ActionError(WORKING_LINK_COLUMN_MSG.configDenied);
  return sid;
}

async function findColumn(columnId: unknown) {
  if (!isConfigId(columnId)) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnNotFound);
  const columns = await loadWorkingLinkColumns();
  const column = columns.find((c) => c.id === columnId);
  if (!column) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnNotFound);
  return { columns, column };
}

const newOptionId = () => `o_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
const revalidate = (sid: string) => revalidatePath(`/spaces/${sid}/customers`);

/** Thêm cột (cuối bảng). */
export async function createWorkingLinkColumn(spaceId: string, draft: WorkingLinkColumnDraft): Promise<{ id: string }> {
  const session = await requireAuth();
  const sid = await assertConfigure(session, spaceId);
  const columns = await loadWorkingLinkColumns();
  if (columns.length >= COLUMN_MAX) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnLimit);
  const parsed = parseColumnDraft(draft, null, columns);
  if ("error" in parsed) throw new ActionError(parsed.error);
  const position = columns.reduce((m, c) => Math.max(m, c.position), -1) + 1;
  const created = await db.customerWorkingLinkColumn.create({
    data: { name: parsed.value.name, type: parsed.value.type, position, options: parsed.value.options as unknown as Prisma.InputJsonValue },
    select: { id: true },
  });
  revalidate(sid);
  return { id: created.id };
}

/** Đổi tên / kiểu / lựa chọn của 1 cột. Đổi kiểu → chuyển giá trị cũ của mọi dòng (convertColumnValues), không hợp thì để trống. */
export async function updateWorkingLinkColumn(spaceId: string, columnId: string, draft: WorkingLinkColumnDraft): Promise<void> {
  const session = await requireAuth();
  const sid = await assertConfigure(session, spaceId);
  const { columns, column } = await findColumn(columnId);
  const parsed = parseColumnDraft(draft, column, columns);
  if ("error" in parsed) throw new ActionError(parsed.error);
  const { name, type } = parsed.value;
  await db.$transaction(async (tx) => {
    let options = parsed.value.options;
    if (type !== column.type && column.key !== "name" && column.key !== "url") {
      const rows = await tx.$queryRaw<{ id: string; values: unknown }[]>`
        SELECT "id", "values" FROM "customer_working_link" WHERE ("values" -> ${column.id}::text) IS NOT NULL`;
      const converted = convertColumnValues(
        rows.map((r) => readValues(r.values)[column.id]),
        { type: column.type, options: column.options },
        { type, options },
        newOptionId,
      );
      options = converted.options;
      for (let i = 0; i < rows.length; i++) {
        const values = { ...readValues(rows[i].values) };
        const v = converted.values[i];
        if (v === undefined || v === null) delete values[column.id];
        else values[column.id] = v;
        await tx.customerWorkingLink.update({ where: { id: rows[i].id }, data: { values: values as Prisma.InputJsonValue } });
      }
    }
    await tx.customerWorkingLinkColumn.update({
      where: { id: column.id },
      data: { name, type, options: options as unknown as Prisma.InputJsonValue },
    });
  });
  revalidate(sid);
}

/** Ẩn / hiện cột trên bảng (form Thêm / Sửa vẫn có ô của cột ẩn). Name không ẩn được. */
export async function setWorkingLinkColumnHidden(spaceId: string, columnId: string, hidden: boolean): Promise<void> {
  const session = await requireAuth();
  const sid = await assertConfigure(session, spaceId);
  const { column } = await findColumn(columnId);
  if (hidden === true && !canHideColumn(column)) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnCannotHide);
  await db.customerWorkingLinkColumn.update({ where: { id: column.id }, data: { hidden: hidden === true } });
  revalidate(sid);
}

/** Đổi thứ tự cột: `ids` = mọi id cột theo thứ tự mới. */
export async function reorderWorkingLinkColumns(spaceId: string, ids: string[]): Promise<void> {
  const session = await requireAuth();
  const sid = await assertConfigure(session, spaceId);
  const columns = await loadWorkingLinkColumns();
  if (!isValidColumnOrder(ids, columns)) throw new ActionError(WORKING_LINK_COLUMN_MSG.orderInvalid);
  await db.$transaction(ids.map((id, position) => db.customerWorkingLinkColumn.update({ where: { id }, data: { position } })));
  revalidate(sid);
}

/** Xoá cột + giá trị của cột đó ở mọi dòng. Cột hệ thống không xoá được. */
export async function deleteWorkingLinkColumn(spaceId: string, columnId: string): Promise<void> {
  const session = await requireAuth();
  const sid = await assertConfigure(session, spaceId);
  const { column } = await findColumn(columnId);
  if (isLockedColumn(column)) throw new ActionError(WORKING_LINK_COLUMN_MSG.columnLocked);
  await db.$transaction([
    db.customerWorkingLinkColumn.delete({ where: { id: column.id } }),
    db.$executeRaw`UPDATE "customer_working_link" SET "values" = "values" - ${column.id}::text WHERE ("values" -> ${column.id}::text) IS NOT NULL`,
  ]);
  revalidate(sid);
}
