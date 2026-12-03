"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { assertViewProjectRow, projectViewSelect } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { invalidateCache } from "@/lib/cache";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { getSpaceAccess, isId, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";
import { IN_DELIVERY } from "@/lib/intake";
import { notifyNeedsHuman } from "@/lib/agent/needs-human-notify";
import { PLAN_NOTE_MAX, type PlanStatus } from "@/lib/projects/plan";
import { partitionApprovals, reviewTransition, type BulkApproveItem, type PlanReviewAction } from "@/lib/projects/plan-item";
import { isPlanReviewer } from "@/lib/projects/plan-review";
import { editWouldApprove } from "@/lib/projects/plan-edit-approve";
import { applyPlanReview, lockWorkItems, PLAN_ITEM_SELECT, planItemFacts, type PlannedReview } from "@/lib/projects/plan-approve";

// Người duyệt (PIC dự án hoặc vai trò hệ thống ADMIN, người thật — isPlanReviewer; bot không bao giờ duyệt) duyệt TỪNG việc Agent PO đề
// xuất (docs/superpowers/specs/2026-11-17-project-per-item-approval-design.md, luật thuần ở src/lib/projects/plan-item.ts):
//  - reviewPlanItems: Duyệt / Góp ý / Bỏ / Khôi phục 1 hoặc nhiều việc (Epic gắn dự án + US / Task con trực tiếp). Từng việc áp luật
//    riêng, việc không hợp lệ bỏ qua và báo lại. Ghi có điều kiện (where plan_state = cũ) trong transaction đã khoá dòng.
//    Ghi lượt duyệt + tác dụng phụ ở src/lib/projects/plan-approve.ts (applyPlanReview — dùng chung với "người duyệt sửa việc = Duyệt").
//    Duyệt US / Task GIAO CHO BOT (chưa DONE, chưa có nhãn ai:*) → gắn "ai:spec-san-sang" để Agent Dev
//    nhận làm (như markSpecReady cũ, chỉ cho việc đó). Giao người / chưa giao → chỉ đổi plan_state. Duyệt Epic = chỉ khung Epic; US con
//    đã duyệt trước đó (khi Epic bị Bỏ rồi Khôi phục) thì lúc này mới chuyển cho Agent Dev. Việc PO đã gắn "Cần người" lúc đề xuất
//    (Agent Dev khó làm nổi): trước khi duyệt vẫn Duyệt / Góp ý / Bỏ được (isPlanStarted); duyệt xong giữ nhãn, không chuyển Agent Dev,
//    và báo người cần xử lý (notifyNeedsHuman).
//  - getPlanEditHint: panel việc hiện "Sửa hoặc giao việc này = duyệt" cho người duyệt khi việc đang chờ duyệt / cần sửa
//    (lib/projects/plan-edit-approve.ts — người duyệt sửa / giao việc chờ duyệt = Duyệt).
//  - requestProjectPlanChanges: "Nhờ PO đề xuất thêm / sửa" cả dự án (planStatus → can-sua + ghi chú) — PO lên lượt đề xuất mới.

const PROJECT_NOT_FOUND = "Dự án không tồn tại hoặc đã bị xoá";
const NOT_REVIEWER = "Chỉ PIC dự án (hoặc admin) duyệt việc PO đề xuất";
const NOT_ASKABLE = "Agent PO đang đề xuất hoặc đã được nhờ sửa — tải lại trang";
const GONE = "Việc không còn trong dự án";

const NEEDS_CHANGES: PlanStatus = "can-sua";
/** Nhờ PO đề xuất thêm / sửa được khi PO đã gửi đề xuất (hoặc dự án đã duyệt theo cách cũ). */
const ASKABLE: readonly PlanStatus[] = ["cho-duyet", "da-duyet"];
const REVIEW_IDS_MAX = 200;

const idSchema = z.string().trim().min(1).max(40);
const noteSchema = z.string().trim().min(1, "Nhập góp ý cho Agent PO").max(PLAN_NOTE_MAX, `Góp ý tối đa ${PLAN_NOTE_MAX} ký tự`);
const changesSchema = z.strictObject({ projectId: idSchema, note: noteSchema });
const reviewSchema = z
  .strictObject({
    projectId: idSchema,
    action: z.enum(["approve", "changes", "drop", "restore"]),
    ids: z.array(idSchema).min(1, "Chọn ít nhất 1 việc").max(REVIEW_IDS_MAX, `Tối đa ${REVIEW_IDS_MAX} việc mỗi lần`),
    note: noteSchema.optional(),
  })
  .refine((v) => v.action !== "changes" || v.note !== undefined, { message: "Nhập góp ý cho Agent PO", path: ["note"] });

interface ReviewableProject {
  id: string;
  spaceId: string;
}

/** Người gọi được duyệt + dự án tồn tại, space xem được. Không phải người duyệt → báo trước, không lộ dự án có hay không. */
async function loadReviewableProject(session: AuthzSession, projectId: string): Promise<ReviewableProject> {
  const project = await db.spaceProject.findUnique({ where: { id: projectId }, select: { id: true, spaceId: true, ...projectViewSelect(session.user.id) } });
  if (!project || !(await isPlanReviewer(session, project))) throw new ActionError(NOT_REVIEWER);
  const access = await getSpaceAccess(session, project.spaceId).catch((err: unknown) => {
    if (err instanceof ActionError) throw new ActionError(PROJECT_NOT_FOUND);
    throw err;
  });
  // Dự án Riêng tư (EXC-1788): người duyệt cũng phải xem được dự án.
  assertViewProjectRow(session, access, project);
  return { id: project.id, spaceId: project.spaceId };
}

async function changed(spaceId: string, workItems: boolean): Promise<void> {
  revalidatePath(`/spaces/${spaceId}/projects`, "layout");
  if (!workItems) return;
  // Nhãn / trạng thái việc đổi → Backlog / Timeline / Calendar của space; việc vừa duyệt / bỏ hiện / ẩn ở sprint (cache 30 giây).
  await invalidateCache(`sprints:${spaceId}`);
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

/** Việc của dự án: Epic gắn dự án, hoặc US / Task con trực tiếp của Epic đó — đã vào Backlog, người duyệt xem được. */
function projectItemWhere(session: AuthzSession, projectId: string): Prisma.WorkItemWhereInput {
  return {
    AND: [
      readableWorkItemWhere(session),
      IN_DELIVERY,
      { OR: [{ projectGroup: { is: { projectId } } }, { parent: { is: { projectGroup: { is: { projectId } } } } }] },
    ],
  };
}

type Planned = PlannedReview;

/** Luật cho cả lượt: Duyệt nhiều → partitionApprovals (Epic trước); thao tác khác → reviewTransition từng việc. */
function planReview(action: PlanReviewAction, items: readonly BulkApproveItem[]): { planned: Planned[]; skipped: SkippedItem[] } {
  if (action === "approve") {
    const { approve, skipped } = partitionApprovals(items);
    const byId = new Map(items.map((i) => [i.id, i]));
    const planned = approve.flatMap((id) => {
      const i = byId.get(id);
      return i ? [{ id, from: i.state, to: "da-duyet" as const, isEpic: i.isEpic }] : [];
    });
    return { planned, skipped: skipped.map(({ label, reason }) => ({ label, reason })) };
  }
  const planned: Planned[] = [];
  const skipped: SkippedItem[] = [];
  for (const i of items) {
    const r = reviewTransition(action, i);
    if ("error" in r) skipped.push({ label: i.label, reason: r.error });
    else planned.push({ id: i.id, from: i.state, to: r.to, isEpic: i.isEpic });
  }
  return { planned, skipped };
}

export interface SkippedItem {
  /** Mã việc (KEY-12) hoặc tên. */
  label: string;
  reason: string;
}

export interface ReviewPlanItemsResult {
  /** Số việc đã đổi trạng thái. */
  done: number;
  /** Số việc vừa chuyển cho Agent Dev (gắn ai:spec-san-sang). */
  toAgentDev: number;
  /** Số việc vừa duyệt mà PO đã đánh dấu "Cần người" lúc đề xuất — giữ nhãn, giờ mới báo người cần xử lý. */
  needsHuman: number;
  skipped: SkippedItem[];
}


/**
 * Duyệt / Góp ý (cần ghi chú) / Bỏ / Khôi phục các việc PO đề xuất của 1 dự án. Một transaction, khoá dòng các việc như transitionTask
 * (bot vừa sửa / nhận việc cùng lúc thì đọc lại trạng thái mới rồi mới áp luật).
 */
export async function reviewPlanItems(input: {
  projectId: string;
  action: PlanReviewAction;
  ids: string[];
  note?: string;
}): Promise<ReviewPlanItemsResult> {
  const session = await requireAuth();
  const data = parseInput(reviewSchema, input);
  const project = await loadReviewableProject(session, data.projectId);
  const ids = [...new Set(data.ids)];
  const now = new Date();
  const result = await db.$transaction(async (tx) => {
    await lockWorkItems(tx, ids);
    const rows = await tx.workItem.findMany({
      where: { AND: [{ id: { in: ids } }, projectItemWhere(session, project.id)] },
      select: PLAN_ITEM_SELECT,
    });
    const found = new Map(rows.map((r) => [r.id, r]));
    const items = ids.flatMap((id) => {
      const r = found.get(id);
      return r ? [planItemFacts(r)] : [];
    });
    const { planned, skipped } = planReview(data.action, items);
    const gone = ids.filter((id) => !found.has(id)).map((id) => ({ label: id, reason: GONE }));
    const { applied, toAgentDev, stuck } = await applyPlanReview(tx, session, {
      projectId: project.id,
      action: data.action,
      planned,
      rows: found,
      now,
      note: data.note,
    });
    return { done: applied.length, toAgentDev, needsHuman: stuck.length, stuck, skipped: [...skipped, ...gone] };
  });
  const { stuck, ...out } = result;
  // Giữ nhãn "Cần người" (Agent Dev không nhận) — người phụ trách / PIC giờ mới được báo. actorId null: người duyệt cũng có thể là người
  // phải xử lý. Lỗi báo chỉ ghi log (notifyNeedsHuman), không làm hỏng lượt duyệt.
  for (const item of stuck) await notifyNeedsHuman({ workItemId: item.id }, null, item.code, null);
  await changed(project.spaceId, out.done > 0);
  return out;
}

/**
 * "Nhờ PO đề xuất thêm / sửa" cả dự án: PO đã gửi đề xuất (cho-duyet) / dự án duyệt theo cách cũ (da-duyet) → "can-sua" + ghi chú (bắt
 * buộc) — /pending của bot báo `plan`, PO lên lượt đề xuất mới. Không đụng việc nào đã có.
 */
export async function requestProjectPlanChanges(input: { projectId: string; note: string }): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(changesSchema, input);
  const project = await loadReviewableProject(session, data.projectId);
  const { count } = await db.spaceProject.updateMany({
    where: { id: project.id, planStatus: { in: [...ASKABLE] } },
    data: { planStatus: NEEDS_CHANGES, planNote: data.note },
  });
  if (count === 0) throw new ActionError(NOT_ASKABLE);
  await changed(project.spaceId, false);
}

/** Panel việc: người xem sửa / giao việc này thì việc được duyệt (gợi ý 1 dòng). Không xem được việc → false (không lộ gì). */
export async function getPlanEditHint(workItemId: string): Promise<boolean> {
  const session = await requireAuth();
  if (!isId(workItemId)) return false;
  const visible = await db.workItem.count({ where: { AND: [{ id: workItemId }, readableWorkItemWhere(session)] } });
  return visible > 0 && editWouldApprove(session, workItemId);
}
