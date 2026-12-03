"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { AGENT_ROLES, roleMatchValues, type AgentRoleName } from "@/lib/agent/memory-model";
import { BOT_CANNOT_EDIT, requireHumanEditor } from "@/lib/agent/human-editor";
import {
  activePromptOf,
  isPromptEditable,
  numberVersions,
  planPromptSave,
  restoreNote,
  validatePromptInput,
  type RolePromptState,
  type RolePromptVersionView,
} from "@/lib/agent/role-prompt-model";

// File vai trò (prompts/<vai>.md của bộ chạy) sửa trên OS — Users → Agent AI → "Xem khung vai trò" (docs/superpowers/specs/
// 2026-11-18-agent-workflow-editor-design.md). Mỗi lần Lưu = 1 phiên bản mới đang dùng; Khôi phục = bản mới chép nội dung bản cũ; Về bản
// gốc = không bản nào dùng → bộ chạy đọc file trong repo. Ai sửa: mọi người đăng nhập (owner quyết), KHÔNG phải bot (requireHumanEditor).
// Bộ chạy đọc bản đang dùng: GET /api/agent/v1/role-prompt?role=<vai> (lượt chạy kế tiếp, không cần deploy).

const roleSchema = z.enum(AGENT_ROLES, "Vai không hợp lệ");
const idSchema = z.string().regex(/^[a-z0-9]{1,30}$/, "Phiên bản không hợp lệ — tải lại trang");
const saveSchema = z.object({ role: roleSchema, contentMd: z.string("Nội dung không hợp lệ"), note: z.string().nullish() });
const VERSIONS_MAX = 100;
const RUNNER_BUILT = "Vai này dựng file vai trò ở bộ chạy — sửa trên OS không có tác dụng";
const CHANGED_MEANWHILE = "Vừa có người khác lưu file vai trò này — tải lại rồi thử tiếp";

const VERSION_SELECT = {
  id: true,
  role: true,
  note: true,
  active: true,
  createdAt: true,
  deactivatedAt: true,
  createdBy: { select: { name: true } },
  deactivatedBy: { select: { name: true } },
} satisfies Prisma.AgentRolePromptSelect;

type VersionRow = Prisma.AgentRolePromptGetPayload<{ select: typeof VERSION_SELECT }>;

function toView(row: VersionRow, numbers: Map<string, number>): RolePromptVersionView {
  return {
    id: row.id,
    number: numbers.get(row.id) ?? 0,
    note: row.note,
    createdBy: row.createdBy.name,
    createdAt: row.createdAt.toISOString(),
    active: row.active,
    deactivatedBy: row.deactivatedBy?.name ?? null,
    deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
  };
}

async function canEditNow(): Promise<boolean> {
  try {
    await requireHumanEditor();
    return true;
  } catch (err) {
    if (err instanceof ActionError && err.message === BOT_CANNOT_EDIT) return false;
    throw err;
  }
}

/** Bản đang dùng + lịch sử phiên bản của 1 vai. Xem: mọi người đăng nhập. */
export async function getRolePromptState(role: unknown): Promise<RolePromptState> {
  await requireAuth();
  const r = parseInput(roleSchema, role);
  const rows = await db.agentRolePrompt.findMany({
    where: { role: { in: roleMatchValues(r) } },
    orderBy: { createdAt: "desc" },
    take: VERSIONS_MAX,
    select: VERSION_SELECT,
  });
  const numbers = numberVersions(rows);
  const activeRow = activePromptOf(rows);
  const [content, canEdit] = await Promise.all([
    activeRow ? db.agentRolePrompt.findUnique({ where: { id: activeRow.id }, select: { contentMd: true } }) : null,
    canEditNow(),
  ]);
  const editableRole = isPromptEditable(r);
  return {
    active: activeRow && content ? { ...toView(activeRow, numbers), contentMd: content.contentMd } : null,
    versions: rows.map((row) => toView(row, numbers)),
    canEdit: canEdit && editableRole,
    editableRole,
  };
}

/** Nội dung 1 phiên bản (nút "Xem" ở lịch sử). */
export async function getRolePromptVersion(id: unknown): Promise<{ id: string; contentMd: string }> {
  await requireAuth();
  const row = await db.agentRolePrompt.findUnique({ where: { id: parseInput(idSchema, id) }, select: { id: true, contentMd: true } });
  if (!row) throw new ActionError("Không tìm thấy phiên bản — tải lại trang");
  return row;
}

/** Bản đang dùng thôi dùng (ghi ai / lúc nào) rồi tạo bản mới đang dùng. Hai người lưu cùng lúc → chỉ mục 1 bản active chặn người sau. */
async function createActiveVersion(role: AgentRoleName, userId: string, contentMd: string, note: string | null): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      await tx.agentRolePrompt.updateMany({
        where: { role: { in: roleMatchValues(role) }, active: true },
        data: { active: false, deactivatedById: userId, deactivatedAt: new Date() },
      });
      await tx.agentRolePrompt.create({ data: { role, contentMd, note, createdById: userId, active: true }, select: { id: true } });
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ActionError(CHANGED_MEANWHILE);
    throw err;
  }
}

async function activeContent(role: AgentRoleName): Promise<{ contentMd: string } | null> {
  return db.agentRolePrompt.findFirst({
    where: { role: { in: roleMatchValues(role) }, active: true },
    orderBy: { createdAt: "desc" },
    select: { contentMd: true },
  });
}

/** Lưu = phiên bản mới đang dùng (lượt chạy kế tiếp của agent vai này dùng ngay). Trùng bản đang dùng → báo, không tạo bản. */
export async function saveRolePrompt(input: unknown): Promise<void> {
  const session = await requireHumanEditor();
  const { role, ...rest } = parseInput(saveSchema, input);
  if (!isPromptEditable(role)) throw new ActionError(RUNNER_BUILT);
  const checked = validatePromptInput({ contentMd: rest.contentMd, note: rest.note ?? null });
  if (!checked.ok) throw new ActionError(checked.error);
  if (planPromptSave(await activeContent(role), checked.value.contentMd).kind === "unchanged") {
    throw new ActionError("Nội dung giống bản đang dùng — chưa có gì để lưu");
  }
  await createActiveVersion(role, session.user.id, checked.value.contentMd, checked.value.note);
}

/** Khôi phục 1 bản cũ = tạo bản mới đang dùng chép nội dung bản đó (lịch sử ghi rõ ai khôi phục bản số mấy). */
export async function restoreRolePrompt(id: unknown): Promise<void> {
  const session = await requireHumanEditor();
  const row = await db.agentRolePrompt.findUnique({
    where: { id: parseInput(idSchema, id) },
    select: { id: true, role: true, contentMd: true, note: true },
  });
  if (!row) throw new ActionError("Không tìm thấy phiên bản — tải lại trang");
  const role = parseInput(roleSchema, row.role === "pm" ? "po" : row.role);
  if (!isPromptEditable(role)) throw new ActionError(RUNNER_BUILT);
  const all = await db.agentRolePrompt.findMany({ where: { role: { in: roleMatchValues(role) } }, select: { id: true, createdAt: true } });
  const number = numberVersions(all).get(row.id) ?? 0;
  if (planPromptSave(await activeContent(role), row.contentMd).kind === "unchanged") throw new ActionError("Bản này đang được dùng rồi");
  await createActiveVersion(role, session.user.id, row.contentMd, restoreNote(number, row.note));
}

/** Về bản gốc: không bản nào dùng nữa → bộ chạy đọc file prompts/<vai>.md trong repo. Ghi ai / lúc nào trên bản vừa thôi dùng. */
export async function revertRolePromptToFile(role: unknown): Promise<void> {
  const session = await requireHumanEditor();
  const r = parseInput(roleSchema, role);
  if (!isPromptEditable(r)) throw new ActionError(RUNNER_BUILT);
  const { count } = await db.agentRolePrompt.updateMany({
    where: { role: { in: roleMatchValues(r) }, active: true },
    data: { active: false, deactivatedById: session.user.id, deactivatedAt: new Date() },
  });
  if (count === 0) throw new ActionError("Agent đang dùng file gốc rồi");
}
