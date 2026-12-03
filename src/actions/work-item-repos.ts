"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess, workItemDeniedReason, type AccessibleWorkItem, type AuthzSession } from "@/lib/authz";
import { toPlanItemState } from "@/lib/projects/plan-item";
import { isPlanReviewer } from "@/lib/projects/plan-review";
import { WORK_ITEM_NOT_FOUND } from "@/lib/work-item-access";
import { loadRepoRegistry } from "@/lib/agent/repos";
import { REPO_LIMITS } from "@/lib/agent/repo-model";
import { parseRepoKeys, repoPickerView, TaskInputError, unusableRepoKeys, type RepoPickerView } from "@/lib/agent/task-write-model";

// Ô "Repo" trong panel việc: việc đụng tới những repo nào (work_item.repoKeys) — agent làm nhiều repo,
// docs/superpowers/specs/2026-11-10-multi-repo-agents-design.md. Quyền (docs/AUTHZ.md): xem được việc → thấy danh sách repo đang dùng
// (chỉ key + tên + loại, không lộ lệnh / biến môi trường); sửa = đúng quyền sửa việc như updateWorkItem (assertWorkItemAccess "edit"),
// THÊM người duyệt plan (PIC dự án / admin, người thật) khi plan của dự án chứa việc đang chờ duyệt: repo dùng chung, Agent PO đề xuất
// repo cho từng US và người duyệt chọn / sửa trước khi duyệt — kể cả US do bot tạo mà PIC không có quyền "sửa việc người khác".
// API agent (PATCH /api/agent/v1/tasks/KEY-12 {repos}) cũng ghi qua updateWorkItemRepos.

const REPO_ACTIVITY_FIELD = "repoKeys";

/** Dữ liệu ô Repo của 1 việc. Không có repo đang dùng → options rỗng (panel ẩn ô). */
export async function getWorkItemRepoField(workItemId: string): Promise<RepoPickerView> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "read");
  const [{ rows }, item] = await Promise.all([
    loadRepoRegistry(),
    db.workItem.findUnique({ where: { id: target.id }, select: { repoKeys: true } }),
  ]);
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
  return repoPickerView(rows, item.repoKeys);
}

const PROJECT_SELECT = { select: { ownerId: true, spaceId: true } } as const;

/**
 * Việc PO đề xuất còn chờ duyệt / cần sửa (plan_state de-xuat | can-sua — src/lib/projects/plan-item.ts), thuộc dự án (Epic gắn dự án / US con
 * của Epic đó), và người gọi là người duyệt dự án đó (PIC / admin, người thật). Chỉ nới cho repo — các ô khác vẫn theo quyền sửa việc.
 */
async function reviewsPlanOf(session: AuthzSession, item: AccessibleWorkItem): Promise<boolean> {
  const row = await db.workItem.findUnique({
    where: { id: item.id },
    select: {
      planState: true,
      projectGroup: { select: { project: PROJECT_SELECT } },
      parent: { select: { projectGroup: { select: { project: PROJECT_SELECT } } } },
    },
  });
  const state = toPlanItemState(row?.planState);
  if (state !== "de-xuat" && state !== "can-sua") return false;
  const project = row?.projectGroup?.project ?? row?.parent?.projectGroup?.project;
  if (!project || project.spaceId !== item.spaceId) return false;
  return isPlanReviewer(session, { ownerId: project.ownerId });
}

/** Quyền đổi repo: sửa được việc, hoặc là người duyệt việc PO đề xuất còn chờ duyệt (reviewsPlanOf). */
async function assertRepoEditAccess(session: AuthzSession, workItemId: string): Promise<AccessibleWorkItem> {
  const item = await assertWorkItemAccess(session, workItemId, "read");
  const denied = await workItemDeniedReason(session, item, "edit");
  if (denied && !(await reviewsPlanOf(session, item))) throw new ActionError(denied);
  return item;
}

const joinKeys = (keys: readonly string[]) => (keys.length > 0 ? keys.join(", ") : null);

/**
 * Thay cả bộ repo của việc. `keys`: key repo đang dùng, tối đa REPO_LIMITS.perTask; [] = bỏ hết (chưa chọn repo — Agent Dev hỏi PO).
 * Ghi lịch sử việc khi có đổi. Trả danh sách đã lưu (đã chuẩn hoá).
 */
export async function updateWorkItemRepos(workItemId: string, keys: unknown): Promise<{ repoKeys: string[] }> {
  const session = await requireAuth();
  const target = await assertRepoEditAccess(session, workItemId);
  let next: string[];
  try {
    next = parseRepoKeys(keys);
  } catch (err) {
    if (err instanceof TaskInputError) throw new ActionError(`Danh sách repo không hợp lệ — mỗi việc chọn tối đa ${REPO_LIMITS.perTask} repo`);
    throw err;
  }
  if (next.length > 0) {
    const bad = unusableRepoKeys(next, (await loadRepoRegistry()).rows);
    if (bad.length > 0) throw new ActionError(`Repo không có hoặc đã ngừng dùng: ${bad.join(", ")} — tải lại trang rồi chọn lại`);
  }

  const current = await db.workItem.findUnique({ where: { id: target.id }, select: { repoKeys: true } });
  if (!current) throw new ActionError(WORK_ITEM_NOT_FOUND);
  if (current.repoKeys.length === next.length && current.repoKeys.every((k, i) => k === next[i])) return { repoKeys: next };

  await db.$transaction([
    db.workItem.update({ where: { id: target.id }, data: { repoKeys: next }, select: { id: true } }),
    db.taskActivity.create({
      data: {
        workItemId: target.id,
        userId: session.user.id,
        field: REPO_ACTIVITY_FIELD,
        oldValue: joinKeys(current.repoKeys),
        newValue: joinKeys(next),
      },
    }),
  ]);
  return { repoKeys: next };
}
