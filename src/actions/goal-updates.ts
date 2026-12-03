"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { GoalStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import {
  assertId,
  canEditKeyResultOf,
  getGoalAccess,
  getGoalGrants,
  requireGoalEditor,
  requireGoalViewer,
  requireKeyResultEditor,
} from "@/lib/goal-access";
import { canModifyGoalUpdate } from "@/lib/goal-rules";
import { statusForScore } from "@/lib/goal-status";
import { createNotification } from "@/lib/notify";
import { createGoalUpdateSchema, editGoalUpdateSchema, parseInput } from "@/lib/validations/goal";
import type { GoalUpdateItem } from "@/lib/goal-types";
import { ActionError } from "@/lib/action-error";

// Cập nhật tiến độ kiểu Jira (Atlassian Goals) cho Goal HOẶC KR.
// Trạng thái/điểm hiện tại của goal/KR = update mới nhất — KHÔNG có gì tự tính từ dữ liệu khác.

const AUTHOR = { select: { id: true, name: true, avatarUrl: true } } as const;
const UPDATE_SELECT = {
  id: true,
  goalId: true,
  keyResultId: true,
  status: true,
  score: true,
  previousStatus: true,
  previousScore: true,
  targetDate: true,
  previousTargetDate: true,
  currentValue: true,
  previousCurrentValue: true,
  body: true,
  createdAt: true,
  editedAt: true,
  author: AUTHOR,
} as const;

type Target = { goalId: string; keyResultId?: undefined } | { keyResultId: string; goalId?: undefined };

/** Thứ tự update của 1 goal/KR: createdAt, rồi id (2 update cùng thời điểm vẫn có thứ tự cố định). */
const NEWEST_FIRST: Prisma.GoalUpdateOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
const OLDEST_FIRST: Prisma.GoalUpdateOrderByWithRelationInput[] = [{ createdAt: "asc" }, { id: "asc" }];

/**
 * Chuẩn hoá cặp trạng thái/điểm (luật Atlassian):
 * - ON_TRACK/AT_RISK/OFF_TRACK suy từ điểm người dùng chấm (bảng màu 0–3/4–6/7–10) → bắt buộc có điểm.
 * - PENDING = bỏ chấm điểm → điểm null.
 * - DONE/PAUSED/CANCELLED chốt tay, giữ điểm nếu có (điểm cuối kỳ).
 */
function normalizeStatus(status: GoalStatus, score: number | null): { status: GoalStatus; score: number | null } {
  if (status === "PENDING") return { status, score: null };
  if (status === "ON_TRACK" || status === "AT_RISK" || status === "OFF_TRACK") {
    if (score == null) throw new ActionError("Hãy chấm điểm (bấm vào 1 trong 10 chấm)");
    return { status: statusForScore(score), score };
  }
  return { status, score };
}

function revalidateGoalPaths(goalId: string) {
  revalidatePath("/goals");
  revalidatePath(`/goals/${goalId}`);
  revalidatePath("/");
}

/** Lịch sử update của goal hoặc KR (mới nhất trước). */
export async function getGoalUpdates(target: Target): Promise<GoalUpdateItem[]> {
  await requireGoalViewer();
  const where = target.goalId
    ? { goalId: assertId(target.goalId, "goalId") }
    : { keyResultId: assertId(target.keyResultId, "keyResultId") };
  return db.goalUpdate.findMany({ where, select: UPDATE_SELECT, orderBy: NEWEST_FIRST, take: 200 });
}

interface UpdateTarget {
  kind: "goal" | "kr";
  id: string;
  goalId: string;
  goalOwnerId: string | null;
  title: string;
}

async function loadTarget(goalId: string | undefined, keyResultId: string | undefined): Promise<UpdateTarget> {
  if (goalId) {
    const g = await db.goal.findUnique({ where: { id: goalId }, select: { id: true, title: true, ownerId: true } });
    if (!g) throw new ActionError("Goal không tồn tại");
    return { kind: "goal", id: g.id, goalId: g.id, goalOwnerId: g.ownerId, title: g.title };
  }
  const kr = await db.goalKeyResult.findUnique({
    where: { id: keyResultId },
    select: { id: true, title: true, goal: { select: { id: true, ownerId: true } } },
  });
  if (!kr) throw new ActionError("Key Result không tồn tại");
  return { kind: "kr", id: kr.id, goalId: kr.goal.id, goalOwnerId: kr.goal.ownerId, title: kr.title };
}

type CurrentState = {
  status: GoalStatus;
  score: number | null;
  startDate: Date | null;
  endDate: Date | null;
  /** Chỉ KR (goal không có cột này → luôn null). */
  currentValue: number | null;
};

/**
 * Khoá hàng goal/KR (SELECT … FOR UPDATE) rồi đọc trạng thái hiện tại TRONG transaction →
 * 2 update đăng cùng lúc xếp hàng nhau, "giá trị trước" luôn đúng.
 */
async function lockCurrent(tx: Prisma.TransactionClient, kind: "goal" | "kr", id: string): Promise<CurrentState> {
  const rows =
    kind === "goal"
      ? await tx.$queryRaw<CurrentState[]>`SELECT status::text AS status, score, "startDate", "endDate", NULL::float8 AS "currentValue" FROM "goal" WHERE id = ${id} FOR UPDATE`
      : await tx.$queryRaw<CurrentState[]>`SELECT status::text AS status, score, "startDate", "endDate", "currentValue" FROM "goal_key_result" WHERE id = ${id} FOR UPDATE`;
  if (!rows[0]) throw new ActionError(kind === "goal" ? "Goal không tồn tại" : "Key Result không tồn tại");
  return rows[0];
}

/** Đăng update: ghi lịch sử + đặt trạng thái/điểm/ngày mục tiêu (+ Current của KR) hiện tại của goal hoặc KR. */
export async function createGoalUpdate(input: unknown) {
  const data = parseInput(createGoalUpdateSchema, input);
  // Đăng update = sửa goal (update của goal) / sửa KR (update của KR) — goal-rules.ts.
  const { session } = data.goalId
    ? await requireGoalEditor(data.goalId)
    : await requireKeyResultEditor(data.keyResultId!);
  const { status, score } = normalizeStatus(data.status, data.score ?? null);
  const target = await loadTarget(data.goalId, data.keyResultId);

  await db.$transaction(async (tx) => {
    const cur = await lockCurrent(tx, target.kind, target.id);
    // undefined = giữ ngày mục tiêu; null = bỏ ngày; Date = đổi ngày.
    const nextTarget = data.targetDate === undefined ? cur.endDate : data.targetDate;
    if (nextTarget && cur.startDate && nextTarget < cur.startDate) {
      throw new ActionError("Ngày mục tiêu phải sau ngày bắt đầu");
    }
    // Current (chỉ KR — schema đã chặn goal): undefined = giữ; null = bỏ số; number = đổi.
    const isKr = target.kind === "kr";
    const nextCurrent = data.currentValue === undefined ? cur.currentValue : data.currentValue;
    const now = new Date();
    await tx.goalUpdate.create({
      data: {
        goalId: target.kind === "goal" ? target.id : null,
        keyResultId: target.kind === "kr" ? target.id : null,
        status,
        score,
        previousStatus: cur.status,
        previousScore: cur.score,
        targetDate: nextTarget,
        previousTargetDate: cur.endDate,
        currentValue: isKr ? nextCurrent : null,
        previousCurrentValue: isKr ? cur.currentValue : null,
        body: data.body,
        authorId: session.user.id,
        createdAt: now,
      },
    });
    const patch = { status, score, endDate: nextTarget, lastUpdateAt: now };
    if (isKr) await tx.goalKeyResult.update({ where: { id: target.id }, data: { ...patch, currentValue: nextCurrent } });
    else await tx.goal.update({ where: { id: target.id }, data: patch });
  });

  // Báo PIC goal khi người khác (Admin / PIC của KR) đăng update.
  if (target.goalOwnerId && target.goalOwnerId !== session.user.id) {
    const what = target.kind === "goal" ? `goal “${target.title}”` : `KR “${target.title}”`;
    after(createNotification({
      userId: target.goalOwnerId,
      type: "goal_update",
      title: "Cập nhật mới trên goal",
      message: `${session.user.name ?? "Ai đó"} đã cập nhật ${what}`.slice(0, 200),
      link: `/goals/${target.goalId}`,
    }).catch(() => {}));
  }

  revalidateGoalPaths(target.goalId);
}

/** Người gọi còn quyền đăng update cho goal / KR của update này không (cùng luật với createGoalUpdate). */
async function canPostOn(
  session: { user: { id: string } },
  upd: { goalId: string | null; keyResult: { goalId: string; ownerId: string | null } | null },
): Promise<boolean> {
  if (upd.goalId) return (await getGoalAccess(session, upd.goalId)).canEdit;
  return upd.keyResult ? canEditKeyResultOf(session, upd.keyResult) : false;
}

/**
 * Sửa/xoá update (goal-rules.ts canModifyGoalUpdate): update của người khác chỉ `goals.edit` (kiểm duyệt); update CỦA
 * MÌNH khi VẪN còn quyền đăng cho goal/KR đó (PIC cũ đã bàn giao không đảo được trạng thái nữa).
 */
async function loadUpdateForWrite(id: string) {
  const session = await requireAuth();
  const upd = await db.goalUpdate.findUnique({
    where: { id: assertId(id) },
    select: {
      id: true, goalId: true, keyResultId: true, authorId: true, createdAt: true,
      targetDate: true, previousTargetDate: true, previousStatus: true, previousScore: true,
      currentValue: true, previousCurrentValue: true,
      keyResult: { select: { goalId: true, ownerId: true } },
    },
  });
  if (!upd) throw new ActionError("Update không tồn tại");
  const grants = await getGoalGrants(session.user.id);
  const isAuthor = upd.authorId === session.user.id;
  const canPost = !grants.editOthers && isAuthor && (await canPostOn(session, upd));
  if (!canModifyGoalUpdate(grants, canPost, isAuthor)) {
    throw new ActionError("Chỉ người viết (khi vẫn còn quyền đăng cập nhật) hoặc người có quyền sửa goal của người khác mới sửa / xoá được cập nhật này");
  }
  return { session, upd, goalId: upd.goalId ?? upd.keyResult?.goalId ?? "" };
}

/** Sửa nội dung chữ của update (không đổi trạng thái/điểm — muốn đổi thì đăng update mới). */
export async function editGoalUpdate(id: string, input: unknown) {
  const { upd, goalId } = await loadUpdateForWrite(id);
  const data = parseInput(editGoalUpdateSchema, input);
  await db.goalUpdate.update({ where: { id: upd.id }, data: { body: data.body, editedAt: new Date() } });
  revalidateGoalPaths(goalId);
}

const sameDay = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

type UpdateForWrite = Awaited<ReturnType<typeof loadUpdateForWrite>>["upd"];
type UpdateTargetWhere = { goalId: string } | { keyResultId: string };

/** Giá trị goal/KR sau khi xoá update mới nhất (currentValue undefined = giữ nguyên; goal bỏ qua cột này). */
interface RestoredState {
  status: GoalStatus;
  score: number | null;
  lastUpdateAt: Date | null;
  endDate?: Date | null;
  currentValue?: number | null;
}

/**
 * Xoá 1 update KHÔNG phải mới nhất: update liền sau nhận "giá trị trước" của update bị xoá. Lịch sử còn lại vẫn
 * nối liền (A → B → C bỏ B thành A → C), nên xoá tiếp tới hết thì goal/KR về đúng trạng thái ban đầu.
 */
async function relinkNextUpdate(tx: Prisma.TransactionClient, where: UpdateTargetWhere, upd: UpdateForWrite) {
  const next = await tx.goalUpdate.findFirst({
    where: {
      AND: [where, { OR: [{ createdAt: { gt: upd.createdAt } }, { createdAt: upd.createdAt, id: { gt: upd.id } }] }],
    },
    orderBy: OLDEST_FIRST,
    select: { id: true },
  });
  if (!next) return;
  await tx.goalUpdate.update({
    where: { id: next.id },
    data: {
      previousStatus: upd.previousStatus,
      previousScore: upd.previousScore,
      previousTargetDate: upd.previousTargetDate,
      previousCurrentValue: upd.previousCurrentValue,
    },
  });
}

/**
 * Xoá update MỚI NHẤT → goal/KR lấy đúng giá trị SAU của update liền trước (mỗi update lưu trạng thái / điểm /
 * ngày mục tiêu / Current sau khi đăng). Không còn update nào → về trạng thái TRƯỚC update này (giữ trạng thái đã
 * có, không ép Pending); ngày mục tiêu / Current chỉ trả lại nếu chưa bị đổi sau đó.
 */
async function stateAfterDeletingLatest(
  tx: Prisma.TransactionClient,
  where: UpdateTargetWhere,
  upd: UpdateForWrite,
  cur: CurrentState,
): Promise<RestoredState> {
  const prev = await tx.goalUpdate.findFirst({
    where,
    orderBy: NEWEST_FIRST,
    select: { status: true, score: true, createdAt: true, targetDate: true, currentValue: true },
  });
  if (prev) {
    return {
      status: prev.status,
      score: prev.score,
      lastUpdateAt: prev.createdAt,
      endDate: prev.targetDate,
      currentValue: prev.currentValue,
    };
  }
  const restoreDate = !sameDay(upd.targetDate, upd.previousTargetDate) && sameDay(cur.endDate, upd.targetDate);
  const restoreCurrent = upd.currentValue !== upd.previousCurrentValue && cur.currentValue === upd.currentValue;
  return {
    status: upd.previousStatus ?? "PENDING",
    score: upd.previousScore ?? null,
    lastUpdateAt: null,
    ...(restoreDate ? { endDate: upd.previousTargetDate } : {}),
    ...(restoreCurrent ? { currentValue: upd.previousCurrentValue } : {}),
  };
}

/**
 * Xoá update. Update mới nhất → goal/KR quay về update liền trước (hoặc trạng thái trước update này khi không còn
 * update nào). Update cũ hơn → nối lại chuỗi "giá trị trước" của update liền sau, goal/KR giữ nguyên.
 */
export async function deleteGoalUpdate(id: string) {
  const { upd, goalId } = await loadUpdateForWrite(id);
  const kind = upd.goalId ? "goal" : "kr";
  const targetId = upd.goalId ?? upd.keyResultId!;
  const where: UpdateTargetWhere = upd.goalId ? { goalId: upd.goalId } : { keyResultId: upd.keyResultId! };

  await db.$transaction(async (tx) => {
    const cur = await lockCurrent(tx, kind, targetId);
    const latest = await tx.goalUpdate.findFirst({ where, orderBy: NEWEST_FIRST, select: { id: true } });
    await tx.goalUpdate.delete({ where: { id: upd.id } });
    if (latest?.id !== upd.id) {
      await relinkNextUpdate(tx, where, upd);
      return;
    }
    const { currentValue, ...patch } = await stateAfterDeletingLatest(tx, where, upd, cur);
    if (kind === "goal") await tx.goal.update({ where: { id: targetId }, data: patch });
    else await tx.goalKeyResult.update({ where: { id: targetId }, data: { ...patch, currentValue } });
  });

  revalidateGoalPaths(goalId);
}
