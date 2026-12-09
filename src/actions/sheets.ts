"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { assertId, assertSpaceAccess, canAccessSpace, isId, readableWorkItemWhere, type AccessLevel } from "@/lib/authz";
import { IN_DELIVERY, isWorkItemIntake } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { WORK_ITEM_STATUSES } from "@/lib/work-item-status";

/** Sheet deal tạo sẵn cho space CRM (cột như file Sale Funnel của Jira; cột deal vẽ ở src/components/crm/sheet-deal-cells.tsx). */
const SALE_FUNNEL_NAME = "Sale Funnel";
const SALE_FUNNEL_COLUMNS = [
  "type", "key", "externalKey", "summary", "customer", "product", "productGroup", "dealValue", "profit", "probability",
  "stage", "phase", "leadSource", "leadBy", "assignee", "leadDate",
];

// Quyền (docs/AUTHZ.md, vai trò của space — docs/SPACE-ROLES.md): xem sheet + kết quả = thành viên space (item lọc thêm
// theo security level); tạo sheet / sửa template sheet dùng chung = "sheet.manage"; xoá sheet = người tạo sheet (khi còn là
// thành viên) hoặc "sheet.delete" (mặc định Owner / Quản lý).
// View riêng của từng người (getUserView / ensureUserView / updateUserView) = xem được sheet.

const SHEET_NOT_FOUND = "Sheet không tồn tại hoặc bạn không có quyền truy cập";
const JQL_MAX = 2000;
const COLUMNS_MAX = 100;
/** Trang kết quả sheet: tối đa 500 dòng / lần (chặn pageSize khổng lồ). */
const PAGE_SIZE_MAX = 500;

/** JSON mảng key cột (chuỗi ngắn) — lưu nguyên chuỗi vào sheet. */
const columnsJson = z
  .string()
  .max(10_000)
  .refine((raw) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length <= COLUMNS_MAX && parsed.every((c) => typeof c === "string" && c.length <= 100);
    } catch {
      return false;
    }
  }, "Danh sách cột không hợp lệ");

const sheetName = z.string().trim().min(1, "Tên sheet bắt buộc").max(100, "Tên sheet tối đa 100 ký tự");
const jqlText = z.string().max(JQL_MAX, `JQL tối đa ${JQL_MAX} ký tự`);

const createSheetSchema = z.object({ name: sheetName, spaceId: z.string(), jql: jqlText.optional(), columns: columnsJson.optional() });
const updateSheetSchema = z
  .object({ name: sheetName.optional(), jql: jqlText.optional(), columns: columnsJson.optional(), hiddenColumns: columnsJson.optional() })
  .strict();
const updateUserViewSchema = z
  .object({ jql: jqlText.optional(), groupBy: z.string().max(50).nullish(), showSumUp: z.boolean().optional() })
  .strict();

/** Sheet + quyền `level` trên space của nó. Không có / không xem được → SHEET_NOT_FOUND (cùng 1 câu). */
async function assertSheetAccess(session: AuthSession, sheetId: unknown, level: AccessLevel = "read") {
  const id = assertId(sheetId, "Mã sheet");
  const sheet = await db.spaceSheet.findUnique({
    where: { id },
    select: { id: true, spaceId: true, createdById: true, isDefault: true },
  });
  if (!sheet || !(await canAccessSpace(session, sheet.spaceId))) throw new ActionError(SHEET_NOT_FOUND);
  if (level !== "read") await assertSpaceAccess(session, sheet.spaceId, level);
  return sheet;
}

// ─── JQL Parser ─────────────────────────────────────────────
// Supports: status = "TODO", status in ("TODO","IN_PROGRESS"), assignee = "name",
//           type in ("Story","Bug"), priority = "HIGH", intake = "PROPOSED", ORDER BY field DESC/ASC
// Field enum (BARE_VALUE_FIELDS) nhận cả giá trị không ngoặc kép: intake = PROPOSED, status in (TODO, DONE).
// Discovery: JQL không lọc intake → chỉ việc đã quyết định làm (IN_DELIVERY, xem sheetIntakeWhere).

interface ParsedJQL {
  filter: Record<string, unknown>;
  sort: { field: string; dir: string };
}

const FIELD_MAP: Record<string, string> = {
  status: "status",
  type: "typeId",
  assignee: "assigneeId",
  reporter: "reporterId",
  parent: "parentId",
  epic: "parentId",
  priority: "priority",
  environment: "environment",
  severity: "severity",
  sprint: "sprintId",
  release: "releaseId",
  duedate: "deadline",
  deadline: "deadline",
  points: "points",
  estimate: "estimate",
  intake: "intake",
};

// Whitelist giá trị enum — filter JQL người dùng lưu có thể chứa giá trị rác.
// Truyền giá trị không hợp lệ vào where enum → PrismaClientValidationError làm sập trang sheet.
const VALID_STATUS = new Set<string>(WORK_ITEM_STATUSES);
const VALID_PRIORITY = new Set(["HIGH", "MEDIUM", "LOW", "CRITICAL"]);
/** Field enum: giá trị viết được không cần ngoặc kép (`intake = PROPOSED`, `status in (TODO, DONE)`). */
const BARE_VALUE_FIELDS = new Set(["status", "priority", "severity", "intake"]);

/** Giá trị của `in (...)` / `not in (...)`: chuỗi trong ngoặc kép; field enum còn nhận danh sách không ngoặc kép. */
function listValues(field: string, raw: string): string[] {
  const quoted = raw.match(/"([^"]+)"/g)?.map((v) => v.replace(/"/g, ""));
  if (quoted?.length) return quoted;
  return BARE_VALUE_FIELDS.has(field) ? raw.split(",").map((v) => v.trim()).filter(Boolean) : [];
}

export async function parseJQL(jql: string): Promise<ParsedJQL> {
  const filter: Record<string, unknown> = {};
  let sort = { field: "createdAt", dir: "desc" };

  if (typeof jql !== "string" || !jql.trim()) return { filter, sort };
  if (jql.length > JQL_MAX) throw new ActionError(`JQL tối đa ${JQL_MAX} ký tự`);

  // Extract ORDER BY
  const orderMatch = jql.match(/ORDER\s+BY\s+(\w+)\s*(ASC|DESC)?/i);
  if (orderMatch) {
    const fieldRaw = orderMatch[1].toLowerCase();
    // fieldRaw đã toLowerCase → map về tên scalar camelCase đúng của WorkItem,
    // nếu không sẽ lệch SORTABLE_SCALAR và âm thầm rơi về createdAt.
    const fieldMap: Record<string, string> = {
      createddate: "createdAt", created: "createdAt", createdat: "createdAt",
      updateddate: "updatedAt", updated: "updatedAt", updatedat: "updatedAt",
      priority: "priority", status: "status", summary: "title",
      assignee: "assignee", duedate: "deadline", deadline: "deadline",
      points: "points", estimate: "estimate",
      timespent: "timeSpent", timeremaining: "timeRemaining",
      tasknumber: "taskNumber", backlogorder: "backlogOrder",
      resolvedat: "resolvedAt", dealvalue: "dealValue",
      profit: "profit", leaddate: "leadDate", externalkey: "externalKey",
    };
    sort = { field: fieldMap[fieldRaw] ?? fieldRaw, dir: (orderMatch[2] ?? "DESC").toUpperCase() === "ASC" ? "asc" : "desc" };
  }

  // Remove ORDER BY clause for condition parsing
  const conditionPart = jql.replace(/ORDER\s+BY\s+.*/i, "").trim();
  if (!conditionPart) return { filter, sort };

  // Split by AND (OR is treated the same — values become an `in` list)
  const conditions = conditionPart.split(/\s+(?:AND|OR)\s+/i);

  for (const cond of conditions) {
    const trimmed = cond.trim();
    if (!trimmed) continue;

    // field not in ("val1","val2")
    const notInMatch = trimmed.match(/^(\w+)\s+not\s+in\s*\(\s*(.+?)\s*\)/i);
    if (notInMatch) {
      const field = notInMatch[1].toLowerCase();
      const values = listValues(field, notInMatch[2]);
      const dbField = FIELD_MAP[field];
      if (dbField && values.length > 0) filter[`${dbField}__not`] = values;
      continue;
    }

    // field in ("val1","val2",...)
    const inMatch = trimmed.match(/^(\w+)\s+in\s*\(\s*(.+?)\s*\)/i);
    if (inMatch) {
      const field = inMatch[1].toLowerCase();
      const values = listValues(field, inMatch[2]);
      const dbField = FIELD_MAP[field];
      if (dbField && values.length > 0) filter[dbField] = values;
      continue;
    }

    // field is NOT EMPTY | field is EMPTY
    const isEmptyMatch = trimmed.match(/^(\w+)\s+is\s+(not\s+)?(?:EMPTY|NULL)/i);
    if (isEmptyMatch) {
      const field = isEmptyMatch[1].toLowerCase();
      const negated = !!isEmptyMatch[2];
      const dbField = FIELD_MAP[field] ?? field;
      filter[`${dbField}__${negated ? "notEmpty" : "empty"}`] = true;
      continue;
    }

    // field != "value"
    const neqMatch = trimmed.match(/^(\w+)\s*!=\s*"([^"]+)"/i);
    if (neqMatch) {
      const field = neqMatch[1].toLowerCase();
      const value = neqMatch[2];
      const dbField = FIELD_MAP[field];
      if (dbField) filter[`${dbField}__not`] = value;
      continue;
    }

    // field = "value"
    const eqMatch = trimmed.match(/^(\w+)\s*=\s*"([^"]+)"/i);
    if (eqMatch) {
      const field = eqMatch[1].toLowerCase();
      const value = eqMatch[2];
      const dbField = FIELD_MAP[field];
      if (dbField) filter[dbField] = value;
      continue;
    }

    // field = VALUE / field != VALUE không ngoặc kép — chỉ field enum (intake = PROPOSED, status != DONE)
    const bareMatch = trimmed.match(/^(\w+)\s*(!=|=)\s*([A-Za-z_]\w*)$/);
    if (bareMatch && BARE_VALUE_FIELDS.has(bareMatch[1].toLowerCase())) {
      const dbField = FIELD_MAP[bareMatch[1].toLowerCase()];
      if (dbField) filter[bareMatch[2] === "!=" ? `${dbField}__not` : dbField] = bareMatch[3];
      continue;
    }

    // numeric comparisons: field >= 5, field < 10, …
    const numCmpMatch = trimmed.match(/^(\w+)\s*(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)/i);
    if (numCmpMatch) {
      const field = numCmpMatch[1].toLowerCase();
      const op = numCmpMatch[2];
      const num = Number(numCmpMatch[3]);
      const dbField = FIELD_MAP[field];
      if (dbField) {
        const key = op === ">=" ? "gte" : op === "<=" ? "lte" : op === ">" ? "gt" : "lt";
        filter[`${dbField}__${key}`] = num;
      }
      continue;
    }

    // text search: summary ~ "keyword", description ~ "..."
    const likeMatch = trimmed.match(/^(\w+)\s*(!?~)\s*"([^"]+)"/i);
    if (likeMatch) {
      const field = likeMatch[1].toLowerCase();
      const negated = likeMatch[2] === "!~";
      const val = likeMatch[3];
      if (field === "summary" || field === "title") filter[negated ? "search__not" : "search"] = val;
      else if (field === "description") filter[negated ? "description__not" : "description"] = val;
      continue;
    }
  }

  return { filter, sort };
}

// ─── CRUD ───────────────────────────────────────────────────

// Ensure a default sheet exists for the space, auto-create if missing.
// Thành viên space mở tab Sheets → tự tạo sheet mặc định; người tạo luôn là người gọi (`createdById` chỉ để tương thích).
export async function ensureDefaultSheet(spaceId: string, createdById?: string) {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "read");
  if (createdById !== undefined && createdById !== session.user.id) throw new ActionError("Người tạo sheet không hợp lệ");

  // Fast path: find any default sheet(s)
  const existing = await db.spaceSheet.findMany({
    where: { spaceId: sid, isDefault: true },
    orderBy: { createdAt: "asc" },
  });

  if (existing.length === 1) return existing[0];

  // Dedupe: if race created multiple, keep oldest, demote the rest to non-default
  if (existing.length > 1) {
    const [keep, ...extras] = existing;
    await db.spaceSheet.updateMany({
      where: { id: { in: extras.map((s) => s.id) } },
      data: { isDefault: false },
    });
    return keep;
  }

  // None exist — create first one
  const space = await db.space.findUnique({ where: { id: sid }, select: { name: true } });
  try {
    return await db.spaceSheet.create({
      data: {
        name: `${space?.name ?? "Space"} sheet`,
        jql: "ORDER BY createdDate DESC",
        filter: "{}",
        columns: JSON.stringify(["type", "key", "summary", "status", "assignee", "priority", "points", "estimate", "updatedAt"]),
        sortConfig: JSON.stringify({ field: "createdAt", dir: "desc" }),
        sortOrder: 0,
        isDefault: true,
        spaceId: sid,
        createdById: session.user.id,
      },
    });
  } catch {
    // Concurrent request beat us — re-fetch
    const row = await db.spaceSheet.findFirst({
      where: { spaceId: sid, isDefault: true },
      orderBy: { createdAt: "asc" },
    });
    if (row) return row;
    throw new Error("Failed to ensure default sheet");
  }
}

/**
 * Space CRM: sheet "Sale Funnel" (deal, cột như file Jira) — tạo nếu chưa có. Trả id sheet (null khi không phải CRM).
 * Ai đọc được space đều gọi được (giống ensureDefaultSheet).
 */
export async function ensureSaleFunnelSheet(spaceId: string): Promise<string | null> {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "read");
  const space = await db.space.findUnique({ where: { id: sid }, select: { type: true } });
  if (space?.type !== "CRM") return null;
  const existing = await db.spaceSheet.findFirst({ where: { spaceId: sid, name: SALE_FUNNEL_NAME }, select: { id: true } });
  if (existing) return existing.id;
  const jql = 'type = "Deal" ORDER BY createdDate DESC';
  const { filter, sort } = await parseJQL(jql);
  const max = await db.spaceSheet.findFirst({ where: { spaceId: sid }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
  const created = await db.spaceSheet.create({
    data: {
      name: SALE_FUNNEL_NAME,
      jql,
      filter: JSON.stringify(filter),
      columns: JSON.stringify(SALE_FUNNEL_COLUMNS),
      sortConfig: JSON.stringify(sort),
      sortOrder: (max?.sortOrder ?? 0) + 1,
      spaceId: sid,
      createdById: session.user.id,
    },
    select: { id: true },
  });
  return created.id;
}

export async function getSheets(spaceId: string) {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "read");
  return db.spaceSheet.findMany({
    where: { spaceId: id },
    include: { createdBy: { select: { name: true } } },
    orderBy: { sortOrder: "asc" },
  });
}

/** null khi sheet không tồn tại hoặc người gọi không xem được space của nó (trang → notFound). */
export async function getSheet(id: string) {
  const session = await requireAuth();
  if (!isId(id)) return null;
  const sheet = await db.spaceSheet.findUnique({ where: { id } });
  if (!sheet || !(await canAccessSpace(session, sheet.spaceId))) return null;
  return sheet;
}

export async function createSheet(data: {
  name: string;
  spaceId: string;
  jql?: string;
  columns?: string;
}) {
  const session = await requireAuth();
  const input = parseInput(createSheetSchema, data);
  const spaceId = await assertSpaceAccess(session, input.spaceId, "sheet.manage");
  const max = await db.spaceSheet.findFirst({ where: { spaceId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });

  const jql = input.jql ?? "ORDER BY createdDate DESC";
  const { filter, sort } = await parseJQL(jql);

  const sheet = await db.spaceSheet.create({
    data: {
      name: input.name,
      jql,
      filter: JSON.stringify(filter),
      columns: input.columns ?? JSON.stringify(["type", "key", "summary", "status", "assignee", "priority", "updatedAt"]),
      sortConfig: JSON.stringify(sort),
      sortOrder: (max?.sortOrder ?? 0) + 1,
      spaceId,
      createdById: session.user.id,
    },
  });

  revalidatePath(`/spaces/${spaceId}/sheets`);
  return sheet;
}

// Update shared template (name, columns) — affects all users
export async function updateSheet(id: string, data: {
  name?: string;
  jql?: string;
  columns?: string;
  hiddenColumns?: string;
}) {
  const session = await requireAuth();
  const input = parseInput(updateSheetSchema, data);
  const current = await assertSheetAccess(session, id, "sheet.manage");

  const updateData: Prisma.SpaceSheetUpdateInput = {};
  if (input.name !== undefined) updateData.name = input.name;
  if (input.columns !== undefined) updateData.columns = input.columns;
  if (input.hiddenColumns !== undefined) updateData.hiddenColumns = input.hiddenColumns;

  if (input.jql !== undefined) {
    const { filter, sort } = await parseJQL(input.jql);
    updateData.jql = input.jql;
    updateData.filter = JSON.stringify(filter);
    updateData.sortConfig = JSON.stringify(sort);
  }

  const sheet = await db.spaceSheet.update({ where: { id: current.id }, data: updateData });
  revalidatePath(`/spaces/${sheet.spaceId}/sheets`);
  return sheet;
}

// ─── Per-user view settings ─────────────────────────────────

export async function getUserView(sheetId: string) {
  const session = await requireAuth();
  const sheet = await assertSheetAccess(session, sheetId);
  return db.spaceSheetUserView.findUnique({
    where: { sheetId_userId: { sheetId: sheet.id, userId: session.user.id } },
  });
}

// Get or create user view with defaults
export async function ensureUserView(rawSheetId: string) {
  const session = await requireAuth();
  const userId = session.user.id;
  const { id: sheetId } = await assertSheetAccess(session, rawSheetId);

  // Fast path: fetch existing view (covers most reads, avoids upsert race)
  const existing = await db.spaceSheetUserView.findUnique({
    where: { sheetId_userId: { sheetId, userId } },
  });
  if (existing) return existing;

  // Create with race-safe fallback: on unique violation (P2002), re-fetch
  const sheet = await db.spaceSheet.findUnique({ where: { id: sheetId } });
  try {
    return await db.spaceSheetUserView.create({
      data: {
        sheetId,
        userId,
        jql: sheet?.jql ?? "ORDER BY createdAt DESC",
        filter: sheet?.filter ?? "{}",
        sortConfig: sheet?.sortConfig ?? JSON.stringify({ field: "createdAt", dir: "desc" }),
        groupBy: sheet?.groupBy,
        showSumUp: false,
      },
    });
  } catch (err) {
    // Concurrent request beat us to it — re-fetch
    const code = (err as { code?: string }).code;
    if (code === "P2002") {
      const row = await db.spaceSheetUserView.findUnique({
        where: { sheetId_userId: { sheetId, userId } },
      });
      if (row) return row;
    }
    throw err;
  }
}

// Update per-user view (filter, sort, groupBy, sumUp)
export async function updateUserView(sheetId: string, data: {
  jql?: string;
  groupBy?: string | null;
  showSumUp?: boolean;
}) {
  const session = await requireAuth();
  const input = parseInput(updateUserViewSchema, data);
  const sheet = await assertSheetAccess(session, sheetId);

  const updateData: Prisma.SpaceSheetUserViewUpdateInput = {};
  if (input.groupBy !== undefined) updateData.groupBy = input.groupBy;
  if (input.showSumUp !== undefined) updateData.showSumUp = input.showSumUp;

  let parsed: { filter: string; sortConfig: string } | null = null;
  if (input.jql !== undefined) {
    const { filter, sort } = await parseJQL(input.jql);
    parsed = { filter: JSON.stringify(filter), sortConfig: JSON.stringify(sort) };
    updateData.jql = input.jql;
    updateData.filter = parsed.filter;
    updateData.sortConfig = parsed.sortConfig;
  }

  const view = await db.spaceSheetUserView.upsert({
    where: { sheetId_userId: { sheetId: sheet.id, userId: session.user.id } },
    update: updateData,
    create: {
      sheetId: sheet.id,
      userId: session.user.id,
      jql: input.jql ?? "ORDER BY createdAt DESC",
      filter: parsed?.filter ?? "{}",
      sortConfig: parsed?.sortConfig ?? JSON.stringify({ field: "createdAt", dir: "desc" }),
      groupBy: input.groupBy,
      showSumUp: input.showSumUp ?? false,
    },
  });

  revalidatePath(`/spaces/${sheet.spaceId}/sheets`);
  return view;
}

export async function deleteSheet(id: string) {
  const session = await requireAuth();
  const sheet = await assertSheetAccess(session, id);
  // Người tạo xoá được sheet của mình (khi vẫn là thành viên); sheet người khác cần quyền xoá của space.
  if (sheet.createdById !== session.user.id) await assertSpaceAccess(session, sheet.spaceId, "sheet.delete");
  if (sheet.isDefault) throw new ActionError("Không xoá được sheet mặc định");
  await db.spaceSheet.delete({ where: { id: sheet.id } });
  revalidatePath(`/spaces/${sheet.spaceId}/sheets`);
}

// ─── Query work items based on sheet filter ─────────────────

export async function getSheetWorkItems(
  spaceId: string,
  filterJson: string,
  sortJson: string,
  page = 1,
  pageSize = 100,
) {
  const session = await requireAuth();
  const sid = await assertSpaceAccess(session, spaceId, "read");
  const filter = parseJsonObject(filterJson);
  const sort = parseJsonObject(sortJson) as { field?: string; dir?: string } | null;
  if (!filter || !sort) return { items: [], total: 0, filterError: true };

  const where: Record<string, unknown> = { spaceId: sid };

  if (filter.status) {
    const s = toArr(filter.status).filter((v) => VALID_STATUS.has(v));
    if (s.length) where.status = { in: s };
  }
  if (filter.status__not) {
    const s = toArr(filter.status__not).filter((v) => VALID_STATUS.has(v));
    if (s.length) where.status = { notIn: s };
  }
  if (filter.typeId) where.workItemType = { name: { in: toArr(filter.typeId), mode: "insensitive" } };
  if (filter.typeId__not) where.workItemType = { name: { notIn: toArr(filter.typeId__not), mode: "insensitive" } };
  if (filter.assigneeId) where.assignee = { name: { in: toArr(filter.assigneeId), mode: "insensitive" } };
  if (filter.assigneeId__not) where.assignee = { name: { notIn: toArr(filter.assigneeId__not), mode: "insensitive" } };
  if (filter.assigneeId__empty) where.assigneeId = null;
  if (filter.assigneeId__notEmpty) where.assigneeId = { not: null };
  if (filter.reporterId) where.reporter = { name: { in: toArr(filter.reporterId), mode: "insensitive" } };
  if (filter.parentId) where.parent = { title: { in: toArr(filter.parentId), mode: "insensitive" } };
  if (filter.parentId__empty) where.parentId = null;
  if (filter.parentId__notEmpty) where.parentId = { not: null };
  if (filter.sprintId) where.sprint = { name: { in: toArr(filter.sprintId), mode: "insensitive" } };
  if (filter.sprintId__empty) where.sprintId = null;
  if (filter.releaseId) where.release = { name: { in: toArr(filter.releaseId), mode: "insensitive" } };
  if (filter.priority) {
    const p = toArr(filter.priority).filter((v) => VALID_PRIORITY.has(v));
    if (p.length) where.priority = { in: p };
  }
  if (filter.priority__not) {
    const p = toArr(filter.priority__not).filter((v) => VALID_PRIORITY.has(v));
    if (p.length) where.priority = { notIn: p };
  }
  if (filter.environment) where.environment = { in: toArr(filter.environment) };
  if (filter.severity) where.severity = { in: toArr(filter.severity) };
  // 'resolution' KHÔNG phải field của WorkItem → bỏ qua (đã gỡ khỏi FIELD_MAP + UI).

  if (typeof filter.points__gte === "number") where.points = { ...(where.points as object), gte: filter.points__gte };
  if (typeof filter.points__lte === "number") where.points = { ...(where.points as object), lte: filter.points__lte };
  if (typeof filter.points__gt  === "number") where.points = { ...(where.points as object), gt:  filter.points__gt };
  if (typeof filter.points__lt  === "number") where.points = { ...(where.points as object), lt:  filter.points__lt };
  if (typeof filter.estimate__gte === "number") where.estimate = { ...(where.estimate as object), gte: filter.estimate__gte };
  if (typeof filter.estimate__lte === "number") where.estimate = { ...(where.estimate as object), lte: filter.estimate__lte };
  if (typeof filter.estimate__gt  === "number") where.estimate = { ...(where.estimate as object), gt:  filter.estimate__gt };
  if (typeof filter.estimate__lt  === "number") where.estimate = { ...(where.estimate as object), lt:  filter.estimate__lt };

  if (filter.search) where.title = { contains: filter.search as string, mode: "insensitive" };
  if (filter.search__not) where.title = { not: { contains: filter.search__not as string, mode: "insensitive" } };
  if (filter.description) where.description = { contains: filter.description as string, mode: "insensitive" };

  // Build orderBy — relation fields need nested syntax
  const sortField = sort.field ?? "createdAt";
  const sortDir: "asc" | "desc" = sort.dir === "asc" ? "asc" : "desc";
  const RELATION_SORT: Record<string, Record<string, unknown>> = {
    assignee: { assignee: { name: sortDir } },
    reporter: { reporter: { name: sortDir } },
    parent: { parent: { title: sortDir } },
    sprint: { sprint: { name: sortDir } },
    type: { workItemType: { name: sortDir } },
  };
  // Chỉ sort theo field scalar CÓ THẬT trên WorkItem. Field lạ (vd cột deal "value" của
  // sheet trong CRM space) → fallback createdAt, tránh PrismaClientValidationError làm sập trang.
  const SORTABLE_SCALAR = new Set([
    "createdAt", "updatedAt", "title", "status", "priority", "points", "estimate",
    "startDate", "endDate", "deadline", "taskNumber", "backlogOrder",
    "severity", "environment", "resolvedAt", "dealValue", "probability", "currency",
    "timeSpent", "timeRemaining", "profit", "leadDate", "externalKey",
  ]);
  const orderBy =
    RELATION_SORT[sortField] ??
    (SORTABLE_SCALAR.has(sortField) ? { [sortField]: sortDir } : { createdAt: sortDir });

  const safePage = Number.isInteger(page) ? Math.max(1, page) : 1;
  const safePageSize = Number.isInteger(pageSize) ? Math.min(PAGE_SIZE_MAX, Math.max(1, pageSize)) : 100;
  // Thành viên space + security level (item có level chỉ thành viên level thấy) + Discovery (mặc định chỉ việc đã quyết
  // định làm), gộp bằng AND với bộ lọc của sheet.
  const scoped: Prisma.WorkItemWhereInput = {
    // Việc PO đề xuất chưa duyệt không hiện ở sheet (lib/projects/plan-visibility.ts).
    AND: [readableWorkItemWhere(session), sheetIntakeWhere(filter), visibleWorkWhere(), where as Prisma.WorkItemWhereInput],
  };

  try {
    const [items, total] = await Promise.all([
      db.workItem.findMany({
        where: scoped,
        include: {
          workItemType: { select: { id: true, name: true, icon: true, color: true } },
          assignee: { select: { id: true, name: true, avatarUrl: true } },
          reporter: { select: { id: true, name: true, avatarUrl: true } },
          parent: { select: { id: true, title: true } },
          product: { select: { id: true, name: true } },
          sprint: { select: { id: true, name: true } },
          stage: { select: { id: true, name: true, color: true, phase: true } },
          customer: { select: { id: true, name: true, company: true } },
          leadSource: { select: { id: true, name: true } },
          leadBy: { select: { id: true, name: true } },
          _count: { select: { subtasks: true, comments: true } },
          customFieldValues: { include: { customField: { select: { id: true, name: true, type: true } } } },
        },
        orderBy,
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      db.workItem.count({ where: scoped }),
    ]);

    return { items, total };
  } catch (err) {
    // Filter/sort lưu sẵn có thể hỏng (enum/field lạ) → đừng để sập nguyên trang sheet.
    console.error("[getSheetWorkItems] query failed — filter/sort không hợp lệ:", err);
    return { items: [], total: 0, filterError: true };
  }
}

function toArr(value: unknown): string[] {
  return Array.isArray(value) ? (value as string[]) : [value as string];
}

/**
 * Discovery trong sheet: `intake = / in` → các trạng thái đó, `intake != / not in` → trừ các trạng thái đó (không phân
 * biệt hoa thường; giá trị lạ bị bỏ). Không lọc intake hợp lệ nào → IN_DELIVERY (đề xuất / Không làm không hiện).
 */
function sheetIntakeWhere(filter: Record<string, unknown>): Prisma.WorkItemWhereInput {
  const intakes = (raw: unknown) =>
    raw === undefined || raw === null ? [] : toArr(raw).map((v) => String(v).toUpperCase()).filter(isWorkItemIntake);
  const include = intakes(filter.intake);
  const exclude = intakes(filter.intake__not);
  const conditions: Prisma.WorkItemWhereInput[] = [
    ...(include.length ? [{ intake: { in: include } }] : []),
    ...(exclude.length ? [{ intake: { notIn: exclude } }] : []),
  ];
  return conditions.length ? { AND: conditions } : IN_DELIVERY;
}

/** JSON object (filter / sort đã lưu) — hỏng hoặc không phải object → null. */
function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (raw === undefined || raw === null || raw === "") return {};
  if (typeof raw !== "string" || raw.length > 20_000) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// Preview: query work items from JQL without saving (first page only). Quyền: như getSheetWorkItems (thành viên space).
export async function previewJQL(spaceId: string, jql: string) {
  const { filter, sort } = await parseJQL(jql);
  const { items } = await getSheetWorkItems(spaceId, JSON.stringify(filter), JSON.stringify(sort));
  return items;
}
