import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { humanUserWhere } from "@/lib/system-users";
import { compareColumns, readOptions, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import { compareWorkingLinks, readCell, type WorkingLinkBoardData, type WorkingLinkCell, type WorkingLinkRow } from "@/lib/crm/customer-working-link-model";
import {
  WORKING_FILE_AREA_DB,
  WORKING_FILE_MSG,
  canAccessWorkingFiles,
  canDeleteWorkingFile,
  defaultWorkingFileColumns,
  workingFileActorOf,
  type WorkingFileActor,
  type WorkingFileArea,
} from "@/lib/working-files/working-file-model";
import { finBrandColumn, finColumns, finTypeColumn, parseFinColumnPref, type FinBrandOption } from "@/lib/working-files/fin-working-file-model";
import {
  PEOPLE_TYPE_COLUMN_ID,
  peopleTypeColumn,
  visiblePeopleFiles,
  withEffectiveTypeCell,
  type PeopleFileAccess,
} from "@/lib/working-files/people-working-file-model";
import { canAccessSalary } from "@/lib/hr/salary-server";

// OGS-302 — lớp DB của tab "Working File" (Tài chính / Nhân sự). Server-only, KHÔNG "use server". Luật: working-file-model.ts.
//  - Vai người gọi đọc lại từ DB mỗi lượt (đổi vai có hiệu lực ngay). Chỉ CEO (v63_ceo) và vai gộp Tài chính & Nhân sự (v63_finppl).
//  - Người không có quyền: loadWorkingFiles trả null (trang không dựng tab, không gửi dòng nào ra trình duyệt); action ném ActionError.
//  - OGS-424: khu Nhân sự lọc thêm theo độ nhạy cảm (people-working-file-model.ts): file Type Lương (kể cả dòng cũ Nhóm Lương, Type trống)
//    chỉ gửi ra khi người gọi có quyền xem lương (canAccessSalary — bot / MCP / API luôn không). Lọc TRƯỚC khi dựng dòng gửi ra trình duyệt.

/** Vai của người gọi cho luật Working File. */
export async function loadWorkingFileActor(session: AuthSession): Promise<WorkingFileActor> {
  const userId = session.user.id;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, roleAssignments: { select: { role: { select: { key: true } } } } },
  });
  return workingFileActorOf(userId, user?.role, user?.roleAssignments.map((a) => a.role.key) ?? []);
}

/** Người gọi có quyền Working File không (dùng để ẩn tab). */
export async function canSeeWorkingFiles(session: AuthSession): Promise<boolean> {
  return canAccessWorkingFiles(await loadWorkingFileActor(session));
}

/** Cần quyền Working File — không có thì ActionError (máy chủ chặn, kể cả gọi thẳng action). */
export async function requireWorkingFileActor(session: AuthSession): Promise<WorkingFileActor> {
  const actor = await loadWorkingFileActor(session);
  if (!canAccessWorkingFiles(actor)) throw new ActionError(WORKING_FILE_MSG.denied);
  return actor;
}

type Tx = Prisma.TransactionClient | typeof db;

const COLUMN_SELECT = { id: true, key: true, name: true, type: true, position: true, hidden: true, options: true } as const;

/** Quyền xem riêng của khu Nhân sự (OGS-424): file lương theo canAccessSalary (đọc lại mỗi lượt; gọi qua bot / MCP / API → false). */
export async function loadPeopleFileAccess(actor: WorkingFileActor): Promise<PeopleFileAccess> {
  if (!canAccessWorkingFiles(actor)) return { canSalary: false };
  return { canSalary: await canAccessSalary(actor.userId) };
}

/** Cột của 1 khu, đúng thứ tự. Khu chưa có cột hệ thống nào (file SQL chưa chạy) → tạo 6 cột mặc định. */
export async function loadWorkingFileColumns(area: WorkingFileArea, tx: Tx = db): Promise<WorkingLinkColumn[]> {
  const where = { area: WORKING_FILE_AREA_DB[area] };
  let rows = await tx.officeWorkingFileColumn.findMany({ where, select: COLUMN_SELECT });
  if (!rows.some((r) => r.key === "name")) {
    await tx.officeWorkingFileColumn.createMany({
      data: defaultWorkingFileColumns(area).map((c) => ({
        id: c.id,
        area: WORKING_FILE_AREA_DB[area],
        key: c.key,
        name: c.name,
        type: c.type,
        position: c.position,
        hidden: c.hidden,
        options: c.options as unknown as Prisma.InputJsonValue,
      })),
      skipDuplicates: true,
    });
    rows = await tx.officeWorkingFileColumn.findMany({ where, select: COLUMN_SELECT });
  }
  // OGS-396: khu Tài chính cần cột Type (file SQL 2026-12-30-ogs396 tạo khi phát hành); OGS-431: cột Brand (file SQL 2026-12-31-ogs431-2).
  // DB chưa chạy file → tạo đúng cột đó, id cố định. Khu Nhân sự: chỉ cột Type (OGS-424, file SQL 2027-01-01-ogs424), không Brand.
  {
    const wanted = area === "finance" ? [finTypeColumn(), finBrandColumn()] : [peopleTypeColumn()];
    const missing = wanted.filter((c) => !rows.some((r) => r.key === c.key));
    if (missing.length > 0) {
      await tx.officeWorkingFileColumn.createMany({
        data: missing.map((c) => ({
          id: c.id,
          area: WORKING_FILE_AREA_DB[area],
          key: c.key,
          name: c.name,
          type: c.type,
          position: c.position,
          hidden: c.hidden,
          options: c.options as unknown as Prisma.InputJsonValue,
        })),
        skipDuplicates: true,
      });
      rows = await tx.officeWorkingFileColumn.findMany({ where, select: COLUMN_SELECT });
    }
  }
  return rows.map((r) => ({ ...r, options: readOptions(r.options) })).sort(compareColumns);
}

const LIMIT = 500;

/** Bảng Working File của 1 khu. Người gọi không có quyền → null (KHÔNG đọc dòng nào). */
export async function loadWorkingFiles(session: AuthSession, area: WorkingFileArea): Promise<WorkingLinkBoardData | null> {
  const actor = await loadWorkingFileActor(session);
  if (!canAccessWorkingFiles(actor)) return null;
  const [columns, allFiles, users, access] = await Promise.all([
    loadWorkingFileColumns(area),
    db.officeWorkingFile.findMany({
      where: { area: WORKING_FILE_AREA_DB[area] },
      select: { id: true, name: true, url: true, values: true, createdById: true, createdAt: true, createdBy: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: LIMIT + 1,
    }),
    db.user.findMany({
      where: { ...humanUserWhere(), accountStatus: { not: "LOCKED" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    area === "hr" ? loadPeopleFileAccess(actor) : null,
  ]);
  // OGS-424: khu Nhân sự bỏ file người gọi không được xem (tên, URL không ra khỏi máy chủ; X/Y không đếm).
  const files = access ? visiblePeopleFiles(allFiles, access) : allFiles;
  const typeColumn = area === "hr" ? (columns.find((c) => c.id === PEOPLE_TYPE_COLUMN_ID) ?? null) : null;
  const valueColumns = columns.filter((c) => c.key !== "name" && c.key !== "url" && c.type !== "CREATED_TIME");
  const rows = files.slice(0, LIMIT).map((f): WorkingLinkRow => {
    const values = typeof f.values === "object" && f.values !== null && !Array.isArray(f.values) ? (f.values as Record<string, unknown>) : {};
    const cells: Record<string, WorkingLinkCell> = {};
    for (const c of valueColumns) {
      const v = readCell(c, values[c.id]);
      if (v !== null) cells[c.id] = v;
    }
    return {
      id: f.id,
      name: f.name,
      url: f.url,
      cells: typeColumn ? withEffectiveTypeCell(cells, f.values, typeColumn) : cells,
      createdByName: f.createdBy?.name ?? null,
      createdAt: f.createdAt.toISOString(),
      canEdit: true,
      canDelete: canDeleteWorkingFile(actor, f),
    };
  });
  // Người đang được gắn ở cột Person mà đã khoá / không còn trong danh sách → vẫn hiện tên.
  const people = [...users];
  const known = new Set(people.map((p) => p.id));
  const missing = new Set<string>();
  for (const r of rows) for (const c of columns) if (c.type === "PERSON") for (const id of (r.cells[c.id] as string[] | undefined) ?? []) if (!known.has(id)) missing.add(id);
  if (missing.size > 0) people.push(...(await db.user.findMany({ where: { id: { in: [...missing] } }, select: { id: true, name: true } })));
  return {
    columns,
    rows: rows.sort(compareWorkingLinks),
    people,
    canAdd: true,
    canConfigure: true,
    truncated: allFiles.length > LIMIT,
  };
}

// ---------- OGS-396: bản FIN Studio V4 (/finance?tab=files) ----------

/** Dữ liệu tab Working File của Tài chính (bản FIN): bảng chung bỏ cột Nhóm + cột đã bật của người xem + quyền sửa cấu trúc cột. */
export interface FinWorkingFilesData extends WorkingLinkBoardData {
  /** Id cột người xem đã bật (đã lưu); null = chưa lưu → 7 cột mặc định. */
  visible: string[] | null;
  /** OGS-431: Brand chọn được (chưa ẩn, mọi khách) + Brand đã ẩn mà link đang gắn (để vẫn hiện tên). */
  brands: FinBrandOption[];
  /** Thêm / đổi tên / xoá cột (cả khu): chỉ CEO. */
  canManageColumns: boolean;
}

/** Cột đã bật của 1 người ở 1 khu (null = chưa lưu / dữ liệu lỗi → mặc định). */
export async function loadWorkingFileColumnPref(userId: string, area: WorkingFileArea): Promise<string[] | null> {
  const pref = await db.officeWorkingFileColumnPref.findUnique({
    where: { userId_area: { userId, area: WORKING_FILE_AREA_DB[area] } },
    select: { visible: true },
  });
  return pref ? parseFinColumnPref(pref.visible) : null;
}

/** Cột đã bật của 1 người ở khu Tài chính (null = chưa lưu / dữ liệu lỗi → mặc định). */
export const loadFinColumnPref = (userId: string): Promise<string[] | null> => loadWorkingFileColumnPref(userId, "finance");

/** Bảng Working File của Tài chính cho bản FIN. Người gọi không có quyền → null (KHÔNG đọc dòng nào). */
export async function loadFinWorkingFiles(session: AuthSession): Promise<FinWorkingFilesData | null> {
  const actor = await loadWorkingFileActor(session);
  if (!canAccessWorkingFiles(actor)) return null;
  const [data, visible] = await Promise.all([loadWorkingFiles(session, "finance"), loadFinColumnPref(actor.userId)]);
  if (!data) return null;
  const columns = finColumns(data.columns);
  return { ...data, columns, visible, canManageColumns: actor.isCeo, brands: await loadFinBrands(columns, data.rows) };
}

const BRAND_LIMIT = 3000;

/**
 * OGS-431 — Brand cho cột Brand: mọi Brand chưa ẩn của mọi khách (danh sách chọn) + Brand đã ẩn mà link đang gắn (chỉ để hiện tên). Brand đã
 * xoá hẳn (khách bị xoá) → không có, ô hiện "—".
 */
export async function loadFinBrands(columns: readonly WorkingLinkColumn[], rows: readonly WorkingLinkRow[]): Promise<FinBrandOption[]> {
  const brandCols = columns.filter((c) => c.type === "BRAND");
  const used = [...new Set(rows.flatMap((r) => brandCols.map((c) => r.cells[c.id]).filter((v): v is string => typeof v === "string")))];
  const list = await db.customerBrand.findMany({
    where: used.length > 0 ? { OR: [{ archivedAt: null }, { id: { in: used } }] } : { archivedAt: null },
    select: { id: true, name: true, archivedAt: true, customer: { select: { name: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: BRAND_LIMIT,
  });
  return list.map((b) => ({ id: b.id, name: b.name, customerName: b.customer.name, archived: b.archivedAt !== null }));
}

// ---------- OGS-424: bản People Studio (/hr/files) ----------

/** Dữ liệu tab Working File của Nhân sự (bản kiểu FIN, không Brand): dòng đã lọc theo quyền + cột đã bật của người xem. */
export interface PeopleWorkingFilesData extends WorkingLinkBoardData {
  /** Id cột người xem đã bật (đã lưu); null = chưa lưu → 6 cột mặc định. */
  visible: string[] | null;
  /** Thêm / đổi tên / xoá cột (cả khu): chỉ CEO (như FIN). */
  canManageColumns: boolean;
}

/** Bảng Working File của Nhân sự. Người gọi không qua cổng → null (KHÔNG đọc dòng nào); file lương chỉ khi có quyền xem lương. */
export async function loadPeopleWorkingFiles(session: AuthSession): Promise<PeopleWorkingFilesData | null> {
  const actor = await loadWorkingFileActor(session);
  if (!canAccessWorkingFiles(actor)) return null;
  const [data, visible] = await Promise.all([loadWorkingFiles(session, "hr"), loadWorkingFileColumnPref(actor.userId, "hr")]);
  if (!data) return null;
  return { ...data, columns: finColumns(data.columns), visible, canManageColumns: actor.isCeo };
}
