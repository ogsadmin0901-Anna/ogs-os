"use server";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/authz";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { BOT_CANNOT_EDIT, requireHumanEditor } from "@/lib/agent/human-editor";
import { NAMED_WORKFLOW_SELECT, invalidateWorkflowCache, toNamedWorkflow } from "@/lib/agent/workflow";
import { loadWorkflowBoard, loadWorkflowList } from "@/lib/agent/workflow-board";
import {
  WORKFLOW_NOTE_MAX,
  adminOnlyDoerChanges,
  changedPersonSteps,
  defaultSteps,
  doerProblem,
  parseWorkflowSteps,
  readStoredSteps,
  stepsChangeNote,
  type WorkflowSteps,
} from "@/lib/agent/workflow-model";
import { loadDoerDirectory } from "@/lib/agent/step-doers";
import { notifyMovedItems, relocateDroppedSteps, waitingAtSteps, type MovedItem } from "@/lib/agent/workflow-relocate";
import {
  copyName,
  defaultForText,
  parseWorkflowMeta,
  reassignDefaults,
  sameWorkflowName,
  type NamedWorkflow,
  type WorkflowMeta,
} from "@/lib/agent/workflow-choice-model";
import type { WorkflowBoardView, WorkflowListView } from "@/lib/agent/workflow-view";

// Quy trình agent CÓ TÊN (Users → Agent AI → Quy trình — docs/superpowers/specs/2026-11-18-agent-workflow-editor-design.md, mục "Đổi
// 2026-11-18 tối"). Xem: mọi người đăng nhập. Tạo / nhân bản / sửa / lưu trữ / khôi phục: mọi người đăng nhập trừ bot (requireHumanEditor)
// — mỗi lần lưu ghi lịch sử (ai, lúc nào, ghi chú, bản bước đã lưu). Mỗi loại việc tối đa 1 quy trình mặc định: nhận loại → quy trình
// khác đang giữ loại đó bị bỏ loại ấy (workflow-choice-model.ts reassignDefaults). Mọi lần ghi khoá bảng (2 người lưu cùng lúc thì người
// sau lỗi "vừa được người khác sửa"). Server áp quy trình: lib/agent/tasks.ts (transitionTask), /pending, task detail (`workflow`).
// Bản linh hoạt (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md): bước tự thêm / đổi thứ tự / "Ai làm". Owner Q2:
// CHỈ admin hệ thống đặt / đổi người làm của "Người duyệt code" + bước người tự thêm (so với bản đang lưu — server từ chối); người làm
// mới đặt phải còn hoạt động (bot đúng vai / người chưa khoá). Xoá / tắt bước tự thêm còn việc đứng ở đó → cùng transaction đẩy việc sang
// bước kế theo bản cũ (lib/agent/workflow-relocate.ts); đổi người làm bước người → báo lại người mới.

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,30}$/, "Quy trình không hợp lệ — tải lại trang");
const noteSchema = z.string().max(WORKFLOW_NOTE_MAX, `Ghi chú tối đa ${WORKFLOW_NOTE_MAX} ký tự`).nullish();
/** updatedAt của quy trình lúc mở màn — người khác lưu trước thì báo, không ghi đè. */
const expectedSchema = z.iso.datetime({ offset: true, message: "Dữ liệu cũ — tải lại trang" });
const saveSchema = z.object({ workflowId: idSchema, steps: z.unknown(), note: noteSchema, expectedUpdatedAt: expectedSchema });
const restoreSchema = z.object({
  historyId: z.string().regex(/^[a-z0-9]{1,30}$/, "Bản lưu không hợp lệ — tải lại trang"),
  expectedUpdatedAt: expectedSchema,
});
const metaUpdateSchema = z.object({ workflowId: idSchema, meta: z.unknown(), expectedUpdatedAt: expectedSchema });
const createSchema = z.object({ meta: z.unknown(), copyFromId: idSchema.nullish() });
const duplicateSchema = z.object({ workflowId: idSchema });
const archiveSchema = z.object({ workflowId: idSchema, archived: z.boolean(), expectedUpdatedAt: expectedSchema });

const CHANGED_MEANWHILE = "Quy trình vừa được người khác sửa — tải lại rồi sửa tiếp";
const UNCHANGED = "Quy trình chưa có gì thay đổi";
const NOT_FOUND = "Không tìm thấy quy trình — tải lại trang";

type Tx = Prisma.TransactionClient;

async function canEditNow(): Promise<boolean> {
  try {
    await requireHumanEditor();
    return true;
  } catch (err) {
    if (err instanceof ActionError && err.message === BOT_CANNOT_EDIT) return false;
    throw err;
  }
}

/** Danh sách quy trình (tên, Dùng khi, mặc định cho loại nào, số việc đang chạy). */
export async function getWorkflowList(): Promise<WorkflowListView> {
  const session = await requireAuth();
  return loadWorkflowList(session, await canEditNow());
}

/** Sơ đồ + số liệu trực tiếp + lịch sử của 1 quy trình (màn tự làm mới ~30 giây). */
export async function getWorkflowBoard(workflowId: unknown): Promise<WorkflowBoardView> {
  const session = await requireAuth();
  const id = parseInput(idSchema, workflowId);
  const board = await loadWorkflowBoard(session, id, await canEditNow());
  if (!board) throw new ActionError(NOT_FOUND);
  return board;
}

const sameSteps = (a: WorkflowSteps, b: WorkflowSteps) => JSON.stringify(a) === JSON.stringify(b);
const asJson = (steps: WorkflowSteps) => steps as unknown as Prisma.InputJsonValue;

/** Khoá bảng (đọc vẫn được) + đọc mọi quy trình — mọi lần ghi đi qua đây. */
async function lockAll(tx: Tx): Promise<{ all: NamedWorkflow[]; updatedAt: Map<string, Date> }> {
  await tx.$executeRaw`LOCK TABLE "agent_workflow" IN EXCLUSIVE MODE`;
  const rows = await tx.agentWorkflow.findMany({ select: { ...NAMED_WORKFLOW_SELECT, updatedAt: true } });
  return { all: rows.map(toNamedWorkflow), updatedAt: new Map(rows.map((r) => [r.id, r.updatedAt])) };
}

function current(locked: { all: NamedWorkflow[]; updatedAt: Map<string, Date> }, id: string, expected: string | null): NamedWorkflow {
  const w = locked.all.find((x) => x.id === id);
  if (!w) throw new ActionError(NOT_FOUND);
  if (expected !== null && locked.updatedAt.get(id)?.toISOString() !== new Date(expected).toISOString()) throw new ActionError(CHANGED_MEANWHILE);
  return w;
}

function assertNameFree(all: readonly NamedWorkflow[], name: string, selfId: string | null): void {
  if (all.some((w) => w.id !== selfId && sameWorkflowName(w.name, name))) throw new ActionError(`Đã có quy trình tên "${name}"`);
}

/** Bỏ loại khỏi quy trình khác (mỗi loại 1 mặc định). Trả ghi chú "Chuyển mặc định … từ …" (null = không đụng ai). */
async function moveDefaults(tx: Tx, all: readonly NamedWorkflow[], selfId: string | null, meta: WorkflowMeta, userId: string, now: Date): Promise<string | null> {
  const changes = reassignDefaults(all, selfId, meta.defaultFor);
  for (const c of changes) {
    await tx.agentWorkflow.update({ where: { id: c.id }, data: { defaultFor: c.defaultFor, updatedById: userId, updatedAt: now }, select: { id: true } });
  }
  if (changes.length === 0) return null;
  const names = changes.map((c) => `"${all.find((w) => w.id === c.id)?.name ?? ""}"`).join(", ");
  return `Chuyển mặc định từ ${names}`;
}

async function addHistory(tx: Tx, workflowId: string, steps: WorkflowSteps, note: string | null, userId: string, now: Date): Promise<void> {
  await tx.agentWorkflowHistory.create({ data: { workflowId, steps: asJson(steps), note, createdById: userId, createdAt: now }, select: { id: true } });
}

function parseMeta(raw: unknown): WorkflowMeta {
  const parsed = parseWorkflowMeta(raw);
  if (!parsed.ok) throw new ActionError(parsed.error);
  return parsed.value;
}

/** Tạo quy trình mới (bước như mặc định), hoặc từ bước của quy trình `copyFromId`. Trả id. */
export async function createNamedWorkflow(input: unknown): Promise<string> {
  const session = await requireHumanEditor();
  const { meta: rawMeta, copyFromId } = parseInput(createSchema, input);
  const meta = parseMeta(rawMeta);
  const id = await db.$transaction(async (tx) => {
    const locked = await lockAll(tx);
    assertNameFree(locked.all, meta.name, null);
    const source = copyFromId ? current(locked, copyFromId, null) : null;
    const steps = source?.steps ?? defaultSteps();
    const now = new Date();
    const moved = await moveDefaults(tx, locked.all, null, meta, session.user.id, now);
    const created = await tx.agentWorkflow.create({
      data: { ...meta, archived: false, steps: asJson(steps), updatedById: session.user.id, updatedAt: now },
      select: { id: true },
    });
    const note = [source ? `Tạo từ "${source.name}"` : "Tạo quy trình", moved].filter(Boolean).join(" · ");
    await addHistory(tx, created.id, steps, note, session.user.id, now);
    return created.id;
  });
  invalidateWorkflowCache();
  return id;
}

/** Nhân bản: bản sao bước + Dùng khi, tên "<tên> (bản sao)", không làm mặc định cho loại nào. Trả id. */
export async function duplicateWorkflow(input: unknown): Promise<string> {
  const { workflowId } = parseInput(duplicateSchema, input);
  const source = await db.agentWorkflow.findUnique({ where: { id: workflowId }, select: { name: true, whenToUse: true } });
  if (!source) throw new ActionError(NOT_FOUND);
  const taken = (await db.agentWorkflow.findMany({ select: { name: true } })).map((r) => r.name);
  return createNamedWorkflow({ meta: { name: copyName(source.name, taken), whenToUse: source.whenToUse, defaultFor: [] }, copyFromId: workflowId });
}

/** Sửa tên / Dùng khi / Mặc định cho. Quy trình đã lưu trữ không làm mặc định được. */
export async function updateWorkflowMeta(input: unknown): Promise<void> {
  const session = await requireHumanEditor();
  const { workflowId, meta: rawMeta, expectedUpdatedAt } = parseInput(metaUpdateSchema, input);
  const meta = parseMeta(rawMeta);
  await db.$transaction(async (tx) => {
    const locked = await lockAll(tx);
    const w = current(locked, workflowId, expectedUpdatedAt);
    if (w.archived && meta.defaultFor.length > 0) throw new ActionError("Quy trình đã lưu trữ không làm mặc định được — bỏ lưu trữ trước");
    assertNameFree(locked.all, meta.name, w.id);
    const changed = [
      w.name !== meta.name ? `Đổi tên "${w.name}" → "${meta.name}"` : null,
      w.whenToUse !== meta.whenToUse ? "Sửa Dùng khi" : null,
      defaultForText(w.defaultFor) !== defaultForText(meta.defaultFor) ? `Mặc định cho: ${defaultForText(meta.defaultFor) || "không loại nào"}` : null,
    ].filter((x): x is string => x !== null);
    if (changed.length === 0) throw new ActionError(UNCHANGED);
    const now = new Date();
    const moved = await moveDefaults(tx, locked.all, w.id, meta, session.user.id, now);
    await tx.agentWorkflow.update({ where: { id: w.id }, data: { ...meta, updatedById: session.user.id, updatedAt: now }, select: { id: true } });
    await addHistory(tx, w.id, w.steps, [...changed, moved].filter(Boolean).join(" · "), session.user.id, now);
  });
  invalidateWorkflowCache();
}

/** Lưu trữ (bỏ khỏi danh sách chọn, thôi làm mặc định — việc đã chọn vẫn chạy theo) / bỏ lưu trữ. */
export async function setWorkflowArchived(input: unknown): Promise<void> {
  const session = await requireHumanEditor();
  const { workflowId, archived, expectedUpdatedAt } = parseInput(archiveSchema, input);
  await db.$transaction(async (tx) => {
    const locked = await lockAll(tx);
    const w = current(locked, workflowId, expectedUpdatedAt);
    if (w.archived === archived) throw new ActionError(UNCHANGED);
    const now = new Date();
    await tx.agentWorkflow.update({
      where: { id: w.id },
      data: { archived, ...(archived ? { defaultFor: [] } : {}), updatedById: session.user.id, updatedAt: now },
      select: { id: true },
    });
    const note = archived
      ? `Lưu trữ${w.defaultFor.length > 0 ? ` (thôi mặc định cho ${defaultForText(w.defaultFor)})` : ""}`
      : "Bỏ lưu trữ";
    await addHistory(tx, w.id, w.steps, note, session.user.id, now);
  });
  invalidateWorkflowCache();
}

/** Người gọi + quyền đặt người làm bước người (owner Q2). */
interface Editor {
  userId: string;
  isAdmin: boolean;
}

/**
 * Ghi bước của quy trình + 1 dòng lịch sử (ghi chú người nhập + "Thêm / Xoá / Đổi thứ tự / Đổi người làm"). Kiểm Q2 + người làm còn
 * hoạt động so với bản đang lưu; việc đang đứng ở bước tự thêm bị xoá / tắt → đẩy sang bước kế (cùng transaction). Sau khi lưu: báo
 * người làm bước chờ người (việc vừa bị đẩy vào, hoặc bước đổi người làm).
 */
async function writeSteps(workflowId: string, steps: WorkflowSteps, note: string | null, expected: string, editor: Editor): Promise<void> {
  const dir = await loadDoerDirectory();
  const { moved, renotify } = await db.$transaction(async (tx) => {
    const locked = await lockAll(tx);
    const w = current(locked, workflowId, expected);
    if (sameSteps(w.steps, steps)) throw new ActionError(UNCHANGED);
    const adminOnly = adminOnlyDoerChanges(w.steps, steps);
    if (adminOnly.length > 0 && !editor.isAdmin) throw new ActionError(`Chỉ Admin đổi được người làm của bước: ${adminOnly.join(", ")}`);
    const doerError = doerProblem(w.steps, steps, dir);
    if (doerError) throw new ActionError(doerError);
    const now = new Date();
    await tx.agentWorkflow.update({ where: { id: w.id }, data: { steps: asJson(steps), updatedById: editor.userId, updatedAt: now }, select: { id: true } });
    const fullNote = [note, stepsChangeNote(w.steps, steps)].filter(Boolean).join(" · ") || null;
    await addHistory(tx, w.id, steps, fullNote, editor.userId, now);
    const movedItems: MovedItem[] = await relocateDroppedSteps(tx, locked.all, w, steps, editor.userId);
    const changed = changedPersonSteps(w.steps, steps);
    const waiting = changed.length > 0 ? await waitingAtSteps(tx, locked.all.map((x) => (x.id === w.id ? { ...x, steps } : x)), w.id, changed) : [];
    return { moved: movedItems, renotify: waiting };
  });
  invalidateWorkflowCache();
  await notifyMovedItems(moved, renotify, editor.userId);
}

/** Lưu các bước của 1 quy trình (bản 2 — kiểm chặt parseWorkflowSteps + người làm). Lượt chạy kế tiếp của agent dùng ngay. */
export async function saveWorkflow(input: unknown): Promise<void> {
  const session = await requireHumanEditor();
  const { workflowId, steps, note, expectedUpdatedAt } = parseInput(saveSchema, input);
  const parsed = parseWorkflowSteps(steps);
  if (!parsed.ok) throw new ActionError(parsed.error);
  await writeSteps(workflowId, parsed.steps, note?.trim() || null, expectedUpdatedAt, { userId: session.user.id, isAdmin: isSystemAdmin(session) });
}

/** Khôi phục 1 bản trong lịch sử = lưu lại các bước của bản đó (thêm 1 dòng lịch sử "Khôi phục bản lưu lúc …"). */
export async function restoreWorkflow(input: unknown): Promise<void> {
  const session = await requireHumanEditor();
  const { historyId, expectedUpdatedAt } = parseInput(restoreSchema, input);
  const row = await db.agentWorkflowHistory.findUnique({ where: { id: historyId }, select: { workflowId: true, steps: true, createdAt: true } });
  if (!row?.workflowId) throw new ActionError("Không tìm thấy bản lưu — tải lại trang");
  const at = row.createdAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  await writeSteps(row.workflowId, readStoredSteps(row.steps), `Khôi phục bản lưu lúc ${at}`, expectedUpdatedAt, {
    userId: session.user.id,
    isAdmin: isSystemAdmin(session),
  });
}
