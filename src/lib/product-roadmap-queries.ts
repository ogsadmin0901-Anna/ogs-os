import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { scopeWhere, type RoadmapScope } from "@/lib/product-roadmap-access";
import { isRejectedPlanDate, validPlanDate } from "@/lib/product-scope";
import {
  ALL_PRODUCTS_KEY,
  EPIC_CAP,
  ITEM_CAP,
  NO_PRODUCT_KEY,
  type RoadmapData,
  type RoadmapEpic,
  type RoadmapItem,
  type RoadmapRef,
  type RoadmapRelease,
} from "@/lib/product-roadmap-types";
import { STAGE_SELECT, isDeclined, stageOf } from "@/lib/work-item-stage";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { displayCode } from "@/lib/work-item-task-code";

// Nạp dữ liệu Roadmap của 1 space SCRUM: mọi Epic người xem đọc được + việc con (US / Task / Bug…) của chúng + release có
// ngày (mốc trên dòng thời gian), rồi lọc theo sản phẩm CỦA EPIC (tất cả / 1 sản phẩm / chưa có sản phẩm). Nạp cả space
// 1 lần để biết các sản phẩm có mặt (bộ chọn). Việc "Không làm" không bao giờ rời server. Module server-only, chỉ page
// /spaces/[spaceId]/roadmap import.

const PERSON = { select: { id: true, name: true, avatarUrl: true } } as const;
const EPIC_WHERE = { workItemType: { name: EPIC_TYPE_NAME } } satisfies Prisma.WorkItemWhereInput;
/** Việc con: mọi loại trừ Epic / Deal (CRM) / Subtask (dev còn 1 loại "Subtask" cũ), cha là 1 epic. */
const CHILD_WHERE = {
  AND: [{ NOT: { workItemType: { name: { in: [EPIC_TYPE_NAME, "Deal", "Subtask"] } } } }, { parent: EPIC_WHERE }],
} satisfies Prisma.WorkItemWhereInput;

const EPIC_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  taskCode: true,
  spaceId: true,
  product: { select: { id: true, name: true } },
  startDate: true,
  endDate: true,
  deadline: true,
  createdAt: true,
  goalId: true,
  roadmapStage: true,
  roadmapRank: true,
  ...STAGE_SELECT,
  assignee: PERSON,
  // Người tạo / phụ trách / owner → client biết epic có phải "của mình" (quyền "Sửa việc của mình").
  reporterId: true,
  assigneeId: true,
  ownerId: true,
} satisfies Prisma.WorkItemSelect;

const ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  taskNumber: true,
  taskCode: true,
  parentId: true,
  ...STAGE_SELECT,
  workItemType: { select: { name: true, icon: true, color: true } },
  assignee: PERSON,
  sprint: { select: { status: true, startDate: true, endDate: true } },
} satisfies Prisma.WorkItemSelect;

const GOAL_SELECT = { id: true, title: true, status: true, score: true, startDate: true, endDate: true, owner: PERSON } satisfies Prisma.GoalSelect;

const RELEASE_SELECT = { id: true, name: true, status: true, releaseDate: true } satisfies Prisma.ReleaseSelect;
const RELEASE_CAP = 200;

type EpicRow = Prisma.WorkItemGetPayload<{ select: typeof EPIC_SELECT }>;
type ItemRow = Prisma.WorkItemGetPayload<{ select: typeof ITEM_SELECT }>;

// OGS-331: `key` hiện cho người dùng = mã TASK-#### (không bao giờ khoá KEY-n); chưa có mã → null (chỉ hiện tên).
function toEpic(row: EpicRow): RoadmapEpic {
  return {
    id: row.id,
    key: displayCode(row) || null,
    title: row.title,
    status: row.status,
    stage: stageOf(row),
    spaceId: row.spaceId ?? "",
    product: row.product,
    endDate: validPlanDate(row.endDate),
    startDate: validPlanDate(row.startDate),
    deadline: validPlanDate(row.deadline),
    createdAt: row.createdAt,
    dateIssue: isRejectedPlanDate(row.startDate) || isRejectedPlanDate(row.endDate),
    goalId: row.goalId,
    assignee: row.assignee,
    reporterId: row.reporterId,
    assigneeId: row.assigneeId,
    ownerId: row.ownerId,
    roadmapStage: row.roadmapStage,
    roadmapRank: row.roadmapRank,
  };
}

function toItem(row: ItemRow & { parentId: string }): RoadmapItem {
  return {
    id: row.id,
    key: displayCode(row) || null,
    title: row.title,
    status: row.status,
    stage: stageOf(row),
    type: row.workItemType,
    parentId: row.parentId,
    sprintStatus: row.sprint?.status ?? null,
    sprintStart: validPlanDate(row.sprint?.startDate),
    sprintEnd: validPlanDate(row.sprint?.endDate),
    assignee: row.assignee,
  };
}

/** Release có ngày hợp lệ (năm 2000–2100); release đã lưu trữ không lên mốc. */
function toReleases(rows: Prisma.ReleaseGetPayload<{ select: typeof RELEASE_SELECT }>[]): RoadmapRelease[] {
  return rows.flatMap((r) => {
    const releaseDate = validPlanDate(r.releaseDate);
    return releaseDate && r.status !== "ARCHIVED" ? [{ id: r.id, name: r.name, status: r.status, releaseDate }] : [];
  });
}

/** Sản phẩm đang chọn → "epic có sản phẩm `productId` có hiện không". */
function productMatcher(key: string): (productId: string | null) => boolean {
  if (key === ALL_PRODUCTS_KEY) return () => true;
  if (key === NO_PRODUCT_KEY) return (productId) => productId === null;
  return (productId) => productId === key;
}

/** `key` = id sản phẩm / NO_PRODUCT_KEY / null (→ tất cả). Id không có mặt trong space → tất cả. */
export async function loadSpaceRoadmap(scope: RoadmapScope, key: string | null): Promise<RoadmapData> {
  // Việc / Epic PO đề xuất chưa duyệt không lên roadmap (lib/projects/plan-visibility.ts).
  const base: Prisma.WorkItemWhereInput = { AND: [scopeWhere(scope), visibleWorkWhere()] };
  const [epicRows, itemRows, releaseRows] = await Promise.all([
    db.workItem.findMany({ where: { AND: [base, EPIC_WHERE] }, select: EPIC_SELECT, orderBy: { taskNumber: "asc" }, take: EPIC_CAP + 1 }),
    db.workItem.findMany({
      where: { AND: [base, CHILD_WHERE] },
      select: ITEM_SELECT,
      orderBy: [{ backlogOrder: "asc" }, { createdAt: "asc" }],
      take: ITEM_CAP + 1,
    }),
    // Release thuộc space (người xem là thành viên — getSpaceRoadmapScope đã kiểm) → mốc trên dòng thời gian.
    db.release.findMany({
      where: { spaceId: scope.space.id, releaseDate: { not: null } },
      select: RELEASE_SELECT,
      orderBy: { releaseDate: "asc" },
      take: RELEASE_CAP,
    }),
  ]);
  const allEpics = epicRows.slice(0, EPIC_CAP).filter((row) => !isDeclined(row));

  const productById = new Map<string, RoadmapRef>();
  for (const e of allEpics) if (e.product) productById.set(e.product.id, e.product);
  const products = [...productById.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
  const product = key && key !== NO_PRODUCT_KEY ? (productById.get(key) ?? null) : null;
  const productKey = product?.id ?? (key === NO_PRODUCT_KEY ? NO_PRODUCT_KEY : ALL_PRODUCTS_KEY);
  const matches = productMatcher(productKey);

  const epics = allEpics.filter((e) => matches(e.product?.id ?? null)).map((e) => toEpic(e));
  const epicIds = new Set(epics.map((e) => e.id));
  // Cha phải là epic đang lên bảng (epic xem được, đúng sản phẩm) → cha bị ẩn thì việc con cũng không lên.
  const items = itemRows
    .slice(0, ITEM_CAP)
    .filter((row): row is ItemRow & { parentId: string } => !isDeclined(row) && !!row.parentId && epicIds.has(row.parentId))
    .map((row) => toItem(row));
  const goalIds = [...new Set(epics.map((e) => e.goalId).filter((id): id is string => !!id))];
  const goals = scope.canViewGoals && goalIds.length
    ? await db.goal.findMany({ where: { id: { in: goalIds } }, select: GOAL_SELECT })
    : scope.canViewGoals ? [] : null;

  return {
    productKey,
    product,
    products,
    space: scope.space,
    epics,
    items,
    releases: toReleases(releaseRows),
    goals,
    canViewGoals: scope.canViewGoals,
    capped: epicRows.length > EPIC_CAP || itemRows.length > ITEM_CAP,
  };
}
