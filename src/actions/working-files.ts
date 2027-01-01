"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { readValues } from "@/lib/crm/customer-working-link-server";
import { columnByKey, optionByKey, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import { WORKING_LINK_MSG, isStatusKey, parseWorkingLinkInput, type WorkingLinkDraft, type WorkingLinkInput } from "@/lib/crm/customer-working-link-model";
import { loadPeopleFileAccess, loadWorkingFileColumns, requireWorkingFileActor } from "@/lib/working-files/working-file-server";
import {
  WORKING_FILE_AREA_DB,
  WORKING_FILE_MSG,
  WORKING_FILE_PATH,
  canDeleteWorkingFile,
  isWorkingFileArea,
  type WorkingFileActor,
  type WorkingFileArea,
} from "@/lib/working-files/working-file-model";
import { canSeePeopleFile, findPeopleDuplicate, isSamePeopleLink, type PeopleFileAccess } from "@/lib/working-files/people-working-file-model";

// OGS-302 — thao tác ghi DÒNG của tab "Working File" (Tài chính / Nhân sự). Cột: working-file-columns.ts. Mọi luật kiểm Ở MÁY CHỦ mỗi
// lượt, TRƯỚC khi đọc / ghi DB (giao diện chỉ ẩn tab / nút), theo working-file-model.ts:
//  - Chỉ CEO và vai gộp Tài chính & Nhân sự (requireWorkingFileActor) — mọi vai khác nhận lỗi không có quyền.
//  - Link phải thuộc đúng khu đang mở (Tài chính / Nhân sự) — khác khu = "không tìm thấy".
//  - Xoá: CEO hoặc người đã thêm link.
//  - OGS-424 (khu Nhân sự): file Type Lương (kể cả dòng cũ Nhóm Lương, Type trống) chỉ người có quyền xem lương — người khác sửa / đóng / xoá
//    nhận "không tìm thấy" (không lộ file có tồn tại); thêm / đổi Type sang Lương cũng chặn. Link trùng (URL chuẩn hoá / ID file Google, mọi
//    file Nhân sự) → chặn, chỉ báo "Link này đã có".

/** Khu hợp lệ + người gọi có quyền Working File. */
async function guard(area: unknown) {
  const session = await requireAuth();
  const actor = await requireWorkingFileActor(session);
  if (!isWorkingFileArea(area)) throw new ActionError(WORKING_FILE_MSG.notFound);
  return { session, actor, area };
}

/** Quyền xem riêng của khu Nhân sự (null = khu khác, không có luật này). */
const accessOf = (area: WorkingFileArea, actor: WorkingFileActor): Promise<PeopleFileAccess | null> =>
  area === "hr" ? loadPeopleFileAccess(actor) : Promise.resolve(null);

/** Link của khu đang mở (khác khu / không có / file Nhân sự người gọi không được xem = "không tìm thấy"). */
async function findFile(area: WorkingFileArea, fileId: unknown, access: PeopleFileAccess | null) {
  if (typeof fileId !== "string" || !isId(fileId)) throw new ActionError(WORKING_FILE_MSG.notFound);
  const file = await db.officeWorkingFile.findUnique({
    where: { id: fileId },
    select: { id: true, area: true, name: true, url: true, values: true, createdById: true },
  });
  if (!file || file.area !== WORKING_FILE_AREA_DB[area]) throw new ActionError(WORKING_FILE_MSG.notFound);
  if (access && !canSeePeopleFile(file.values, access)) throw new ActionError(WORKING_FILE_MSG.notFound);
  return file;
}

/** Khu Nhân sự: giá trị sau khi lưu không được là file Lương nếu người gọi không có quyền xem lương. */
function assertPeopleType(access: PeopleFileAccess | null, values: WorkingLinkInput["values"]): void {
  if (access && !canSeePeopleFile(values, access)) throw new ActionError(WORKING_FILE_MSG.salaryDenied);
}

/** Khu Nhân sự: chặn link trùng với MỌI file Nhân sự (kể cả file người gọi không xem được — chỉ báo "Link này đã có", không lộ tên). */
async function assertNoPeopleDuplicate(area: WorkingFileArea, url: string, exceptId: string | null): Promise<void> {
  if (area !== "hr") return;
  const files = await db.officeWorkingFile.findMany({ where: { area: WORKING_FILE_AREA_DB.hr }, select: { id: true, url: true } });
  if (findPeopleDuplicate(url, files, exceptId)) throw new ActionError(WORKING_FILE_MSG.duplicate);
}

/** Ô Person chỉ giữ người dùng có thật. */
async function keepRealPeople(columns: readonly WorkingLinkColumn[], values: WorkingLinkInput["values"]): Promise<WorkingLinkInput["values"]> {
  const personCols = columns.filter((c) => c.type === "PERSON" && Array.isArray(values[c.id]));
  const ids = [...new Set(personCols.flatMap((c) => values[c.id] as string[]))];
  if (ids.length === 0) return values;
  const real = new Set((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((u) => u.id));
  const out = { ...values };
  for (const c of personCols) {
    const kept = (out[c.id] as string[]).filter((id) => real.has(id));
    if (kept.length > 0) out[c.id] = kept;
    else delete out[c.id];
  }
  return out;
}

/**
 * OGS-431 — ô Brand (cột kiểu BRAND, chỉ khu Tài chính): chỉ nhận Brand có thật, chưa ẩn. Ngoại lệ: Brand link ĐANG gắn (`before`) đã ẩn sau
 * đó → giữ được khi sửa các ô khác (không tự xoá, không báo lỗi).
 */
async function assertBrands(columns: readonly WorkingLinkColumn[], values: WorkingLinkInput["values"], before: Record<string, unknown> = {}): Promise<void> {
  const check = columns
    .filter((c) => c.type === "BRAND" && typeof values[c.id] === "string" && values[c.id] !== before[c.id])
    .map((c) => values[c.id] as string);
  if (check.length === 0) return;
  const ids = [...new Set(check)];
  const found = await db.customerBrand.count({ where: { id: { in: ids }, archivedAt: null } });
  if (found !== ids.length) throw new ActionError(WORKING_FILE_MSG.brandInvalid);
}

const revalidate = (area: WorkingFileArea) => revalidatePath(WORKING_FILE_PATH[area]);

/** Thêm 1 link: Status Active (nếu form không chọn), ghi người thêm = người gọi, ngày thêm = lúc lưu. */
export async function createWorkingFile(area: WorkingFileArea, draft: WorkingLinkDraft): Promise<{ id: string }> {
  const { session, actor, area: a } = await guard(area);
  const access = await accessOf(a, actor);
  const columns = await loadWorkingFileColumns(a);
  const parsed = parseWorkingLinkInput(columns, draft);
  if ("error" in parsed) throw new ActionError(parsed.error);
  assertPeopleType(access, parsed.value.values);
  await assertNoPeopleDuplicate(a, parsed.value.url, null);
  await assertBrands(columns, parsed.value.values);
  const values = await keepRealPeople(columns, parsed.value.values);
  const created = await db.officeWorkingFile.create({
    data: {
      area: WORKING_FILE_AREA_DB[a],
      name: parsed.value.name,
      url: parsed.value.url,
      values: values as Prisma.InputJsonValue,
      createdById: session.user.id,
    },
    select: { id: true },
  });
  revalidate(a);
  return { id: created.id };
}

/** Sửa các ô của link. Cột không có trong form giữ giá trị cũ. */
export async function updateWorkingFile(area: WorkingFileArea, fileId: string, draft: WorkingLinkDraft): Promise<void> {
  const { actor, area: a } = await guard(area);
  const access = await accessOf(a, actor);
  const file = await findFile(a, fileId, access);
  const columns = await loadWorkingFileColumns(a);
  const before = readValues(file.values);
  const parsed = parseWorkingLinkInput(columns, draft, { name: file.name, url: file.url, values: before });
  if ("error" in parsed) throw new ActionError(parsed.error);
  assertPeopleType(access, parsed.value.values);
  // Chỉ kiểm trùng khi đổi link (link cũ đã trùng từ trước vẫn sửa được các ô khác).
  if (!isSamePeopleLink(parsed.value.url, file.url)) await assertNoPeopleDuplicate(a, parsed.value.url, file.id);
  await assertBrands(columns, parsed.value.values, before);
  const values = await keepRealPeople(columns, parsed.value.values);
  await db.officeWorkingFile.update({
    where: { id: file.id },
    data: { name: parsed.value.name, url: parsed.value.url, values: values as Prisma.InputJsonValue },
  });
  revalidate(a);
}

/** Đổi Status Active ↔ Closed (đóng / mở lại link). */
export async function setWorkingFileStatus(area: WorkingFileArea, fileId: string, status: "active" | "closed"): Promise<void> {
  const { actor, area: a } = await guard(area);
  if (!isStatusKey(status)) throw new ActionError(WORKING_LINK_MSG.statusInvalid);
  const file = await findFile(a, fileId, await accessOf(a, actor));
  const columns = await loadWorkingFileColumns(a);
  const col = columnByKey(columns, "status");
  const opt = optionByKey(col, status);
  if (!col || !opt) throw new ActionError(WORKING_LINK_MSG.statusInvalid);
  const values = { ...readValues(file.values), [col.id]: opt.id };
  await db.officeWorkingFile.update({ where: { id: file.id }, data: { values: values as Prisma.InputJsonValue } });
  revalidate(a);
}

/** Xoá hẳn 1 link (giao diện đã hỏi xác nhận): CEO hoặc người đã thêm. */
export async function deleteWorkingFile(area: WorkingFileArea, fileId: string): Promise<void> {
  const { actor, area: a } = await guard(area);
  const file = await findFile(a, fileId, await accessOf(a, actor));
  if (!canDeleteWorkingFile(actor, file)) throw new ActionError(WORKING_FILE_MSG.deleteDenied);
  await db.officeWorkingFile.delete({ where: { id: file.id } });
  revalidate(a);
}
