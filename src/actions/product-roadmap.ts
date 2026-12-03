"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getEpic } from "@/actions/epics";
import { getProducts } from "@/actions/lookups";
import { getSpaceMembers } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { getWorkItemPanelData } from "@/actions/work-item-panel";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess, isId, readableWorkItemWhere, WORK_ITEM_NOT_FOUND, type AuthzSession } from "@/lib/authz";
import { DATE_ONLY_ERROR, isDateOrderValid, parseDateOnly } from "@/lib/date-only";
import { EPIC_TYPE_NAME } from "@/lib/epic-type";
import { planRoadmapRanks, type RankUpdate } from "@/lib/product-roadmap-rank";
import { EPIC_CAP, ROADMAP_STAGES, type RoadmapStage } from "@/lib/product-roadmap-types";
import { requireAuth } from "@/lib/require-auth";
import { myProjectItemIds } from "@/lib/projects/project-item-access";

// Tab Roadmap của space (dòng thời gian + bảng giai đoạn). Mọi hàm kiểm quyền TRƯỚC khi đọc / ghi (docs/AUTHZ.md):
// - getRoadmapPanelData: người xem ĐỌC được item → Epic mở EpicDetailPanel, việc khác mở WorkItemDetailPanel. `projectEditor` = việc
//   thuộc dự án người xem là PIC / người tạo / người tham gia (người thật) → panel mở ô sửa như việc của mình (server vẫn kiểm).
// - moveRoadmapEpic: kéo thẻ epic sang cột khác / đổi thứ tự trong ô — cần quyền SỬA epic.
// - scheduleRoadmapEpic: xếp / dời / kéo dài / bỏ lịch epic trên dòng thời gian (startDate + endDate) — cần quyền SỬA epic.

export async function getRoadmapPanelData(id: unknown) {
  const session = await requireAuth();
  const access = await assertWorkItemAccess(session, id, "read");
  if (!access.spaceId) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const spaceId = access.spaceId;
  const [type, space, inMyProject] = await Promise.all([
    access.typeId ? db.workItemType.findUnique({ where: { id: access.typeId }, select: { name: true } }) : null,
    db.space.findUnique({ where: { id: spaceId }, select: { key: true } }),
    myProjectItemIds(session.user.id, [{ id: access.id, parentId: access.parentId }]),
  ]);
  const projectEditor = inMyProject.has(access.id);
  if (type?.name === EPIC_TYPE_NAME) {
    const [epic, members, products] = await Promise.all([getEpic(access.id), getSpaceMembers(spaceId).then(withoutSystemUsers), getProducts()]);
    if (!epic) throw new ActionError(WORK_ITEM_NOT_FOUND);
    return {
      kind: "epic" as const,
      epic,
      members,
      products: products.map((p) => ({ id: p.id, name: p.name })),
      spaceId,
      spaceKey: space?.key ?? "",
      projectEditor,
    };
  }
  return { kind: "item" as const, ...(await getWorkItemPanelData(access.id)), projectEditor };
}

const BOARD_CHANGED = "Roadmap vừa thay đổi — tải lại trang rồi thử lại";

const MoveInput = z.object({
  epicId: z.string().min(1).max(40),
  /** undefined = giữ cột; null = về tự xếp theo tiến độ; còn lại = cột chọn tay. */
  stage: z.enum(ROADMAP_STAGES).nullable().optional(),
  /** Thứ tự mới của CẢ ô chứa epic (gồm epicId), lấy trên bảng chưa lọc. Bỏ trống = không đổi thứ tự. */
  orderedIds: z.array(z.string()).min(1).max(EPIC_CAP).optional(),
});

export interface MoveRoadmapEpicResult {
  stage: RoadmapStage | null;
  ranks: RankUpdate[];
}

/** Rank mới cho ô (chỉ ghi các thẻ cần đổi). Mọi id phải là epic xem được, cùng space với epic đang chuyển. */
async function ranksFor(session: Awaited<ReturnType<typeof requireAuth>>, epicId: string, spaceId: string, orderedIds: string[]) {
  const ids = [...new Set(orderedIds)];
  if (ids.length !== orderedIds.length || !ids.includes(epicId) || !ids.every(isId)) throw new ActionError("Thứ tự thẻ không hợp lệ");
  const rows = await db.workItem.findMany({
    where: { AND: [{ id: { in: ids } }, { spaceId }, { workItemType: { name: EPIC_TYPE_NAME } }, readableWorkItemWhere(session)] },
    select: { id: true, roadmapRank: true },
  });
  if (rows.length !== ids.length) throw new ActionError(BOARD_CHANGED);
  const rankOf = new Map(rows.map((r) => [r.id, r.roadmapRank]));
  return planRoadmapRanks(ids.map((id) => ({ id, rank: rankOf.get(id) ?? null })), epicId);
}

/** Epic người xem SỬA được (xem được + quyền edit của space) — không phải epic → lỗi. */
async function editableRoadmapEpic(session: AuthzSession, epicId: string): Promise<{ id: string; spaceId: string }> {
  const epic = await assertWorkItemAccess(session, epicId, "edit");
  if (!epic.spaceId) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const type = epic.typeId ? await db.workItemType.findUnique({ where: { id: epic.typeId }, select: { name: true } }) : null;
  if (type?.name !== EPIC_TYPE_NAME) throw new ActionError("Chỉ epic mới xếp được trên Roadmap");
  return { id: epic.id, spaceId: epic.spaceId };
}

/** Kéo thẻ epic trên bảng Roadmap: đổi cột (roadmapStage) và / hoặc thứ tự trong ô (roadmapRank). */
export async function moveRoadmapEpic(input: unknown): Promise<MoveRoadmapEpicResult> {
  const session = await requireAuth();
  const parsed = MoveInput.safeParse(input);
  if (!parsed.success) throw new ActionError("Dữ liệu chuyển epic không hợp lệ");
  const { epicId, stage, orderedIds } = parsed.data;
  if (stage === undefined && !orderedIds) throw new ActionError("Chưa chọn cột hay vị trí mới cho epic");

  const epic = await editableRoadmapEpic(session, epicId);

  const ranks = orderedIds ? await ranksFor(session, epic.id, epic.spaceId, orderedIds) : [];
  const movedRank = ranks.find((r) => r.id === epic.id)?.rank;
  const current = await db.workItem.findUnique({ where: { id: epic.id }, select: { roadmapStage: true } });
  const nextStage = stage === undefined ? (current?.roadmapStage ?? null) : stage;

  await db.$transaction([
    db.workItem.update({
      where: { id: epic.id },
      data: {
        ...(stage !== undefined ? { roadmapStage: stage } : {}),
        ...(movedRank !== undefined ? { roadmapRank: movedRank } : {}),
      },
    }),
    ...ranks
      .filter((r) => r.id !== epic.id)
      .map((r) => db.workItem.update({ where: { id: r.id }, data: { roadmapRank: r.rank } })),
  ]);
  revalidatePath(`/spaces/${epic.spaceId}/roadmap`);
  return { stage: nextStage, ranks };
}

const ScheduleInput = z.object({
  epicId: z.string().min(1).max(40),
  /** Ngày lịch "YYYY-MM-DD" (giờ VN); cả 2 null = bỏ lịch. */
  start: z.string().max(10).nullable(),
  end: z.string().max(10).nullable(),
});

export interface ScheduleRoadmapEpicResult {
  startDate: string | null;
  endDate: string | null;
}

/**
 * Dòng thời gian của Roadmap: đặt ngày bắt đầu + kết thúc của epic (kéo từ "Chưa lên lịch" vào tháng, kéo thanh sang
 * tháng khác, kéo mép phải, hoặc chọn tháng trong menu); start = end = null → bỏ lịch (xoá 2 ngày, giữ hạn / sprint).
 */
export async function scheduleRoadmapEpic(input: unknown): Promise<ScheduleRoadmapEpicResult> {
  const session = await requireAuth();
  const parsed = ScheduleInput.safeParse(input);
  if (!parsed.success) throw new ActionError("Dữ liệu lịch epic không hợp lệ");
  const { epicId, start, end } = parsed.data;
  if ((start === null) !== (end === null)) throw new ActionError("Cần cả tháng bắt đầu và tháng kết thúc");
  const startDate = start === null ? null : parseDateOnly(start);
  const endDate = end === null ? null : parseDateOnly(end);
  if ((start !== null && !startDate) || (end !== null && !endDate)) throw new ActionError(DATE_ONLY_ERROR);
  if (!isDateOrderValid(startDate, endDate)) throw new ActionError("Tháng kết thúc phải từ tháng bắt đầu trở đi");

  const epic = await editableRoadmapEpic(session, epicId);
  await db.workItem.update({ where: { id: epic.id }, data: { startDate, endDate } });
  revalidatePath(`/spaces/${epic.spaceId}/roadmap`);
  return { startDate: start, endDate: end };
}
