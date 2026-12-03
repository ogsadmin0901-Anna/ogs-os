"use server";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { AGENT_ROLES, roleMatchValues, type AgentRoleName } from "@/lib/agent/memory-model";
import { previewMemoryContext } from "@/lib/agent/memory";
import {
  normalizeTaskCode,
  parseLimits,
  previewErrorMessage,
  roleCard,
  roleInstances,
  type ProfileRow,
  type RoleDetailView,
  type RolePreviewView,
  type RoleProfileView,
} from "@/lib/agent-training/role-view";

// Hồ sơ vai (Users → Agent AI → chọn 1 agent → "Xem khung vai trò"): khung vai trò + cấu hình bộ chạy báo lên
// (agent_role_profile, POST /api/agent/v1/me/profile — lib/agent/role-profile.ts), kiến thức của vai, xem trước agent nhận gì cho 1
// việc / dự án (previewMemoryContext — chỉ đọc, không ghi nhật ký / useCount). CHỈ ADMIN hệ thống, như actions/agent-training.ts.
// Chỉ đọc — không ghi gì.

/** Mục "Luôn đưa" tối đa trả về trang chi tiết (như PINNED_ROWS_MAX của lib/agent/memory.ts). */
const CORE_ITEMS_MAX = 200;

async function requireTrainer(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError("Chỉ Admin mới dạy agent");
  return session;
}

const roleSchema = z.enum(AGENT_ROLES, "Vai không hợp lệ");
const idSchema = z.string().regex(/^[a-z0-9]{1,30}$/, "Dự án không hợp lệ — tải lại trang");

const previewSchema = z
  .object({
    role: roleSchema,
    task: z
      .string("Mã việc không hợp lệ")
      .max(40, "Mã việc không hợp lệ")
      .nullish()
      .transform((v, ctx) => {
        if (!v?.trim()) return null;
        const code = normalizeTaskCode(v);
        if (!code) ctx.addIssue({ code: "custom", message: "Mã việc chưa đúng dạng — gõ như EXC-12" });
        return code;
      }),
    project: idSchema.nullish().transform((v) => v ?? null),
  })
  .refine((v) => !(v.task && v.project), "Chọn việc hoặc dự án, không chọn cả hai")
  // Không có việc → bộ chạy lấy kiến thức mọi space người xem đọc được (admin = mọi space) — không giống lượt chạy thật nào.
  .refine((v) => v.task || v.project, "Nhập mã việc hoặc chọn dự án");

// ---------- Đọc ra ----------

const PROFILE_SELECT = {
  id: true,
  agentName: true,
  role: true,
  model: true,
  effort: true,
  runnerVersion: true,
  promptVersion: true,
  reportedAt: true,
  limits: true,
  user: { select: { name: true } },
} satisfies Prisma.AgentRoleProfileSelect;

const PROFILE_DETAIL_SELECT = {
  ...PROFILE_SELECT,
  promptMd: true,
  tools: true,
  browser: true,
  knowledgeSource: true,
} satisfies Prisma.AgentRoleProfileSelect;

type ProfileSelected = Prisma.AgentRoleProfileGetPayload<{ select: typeof PROFILE_SELECT }> & { promptMd?: string };

function toProfileRow(row: ProfileSelected): ProfileRow {
  return {
    id: row.id,
    agentName: row.agentName,
    botName: row.user.name,
    role: row.role,
    model: row.model,
    effort: row.effort,
    runnerVersion: row.runnerVersion,
    promptVersion: row.promptVersion,
    reportedAt: row.reportedAt,
    limits: row.limits,
    ...(row.promptMd !== undefined && { promptMd: row.promptMd }),
  };
}

/** Mục kiến thức áp cho vai: không ghi vai (= mọi vai) hoặc có vai đó ("po" khớp cả "pm" cũ) — như roleCond của lib/agent/memory.ts. */
function roleWhere(role: AgentRoleName): Prisma.AgentMemoryWhereInput {
  return { OR: [{ roles: { isEmpty: true } }, { roles: { hasSome: roleMatchValues(role) } }] };
}

const COUNT_SELECT = { roles: true, status: true, pinned: true } satisfies Prisma.AgentMemorySelect;

/** 1 vai: hồ sơ mới nhất (khung vai trò, công cụ, giới hạn), các bản chạy, kiến thức Luôn đưa đang dùng, dự án để xem trước. */
export async function getRoleDetail(role: unknown): Promise<RoleDetailView> {
  await requireTrainer();
  const r = parseInput(roleSchema, role);
  const matches = roleWhere(r);
  const [profiles, knowledge, core, projects] = await Promise.all([
    db.agentRoleProfile.findMany({ where: { role: { in: roleMatchValues(r) } }, select: PROFILE_DETAIL_SELECT }),
    db.agentMemory.findMany({ where: { AND: [matches, { status: { in: ["ACTIVE", "DRAFT"] } }] }, select: COUNT_SELECT }),
    db.agentMemory.findMany({
      where: { AND: [matches, { status: "ACTIVE", pinned: true }] },
      // Như bộ chạy nhận: mới sửa trước (trần độ dài bỏ mục cũ hơn).
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: CORE_ITEMS_MAX,
      select: { id: true, title: true, summary: true, kind: true, roles: true, space: { select: { key: true } } },
    }),
    db.spaceProject.findMany({
      orderBy: [{ space: { key: "asc" } }, { name: "asc" }],
      select: { id: true, name: true, space: { select: { key: true } } },
    }),
  ]);

  const now = new Date();
  const instances = roleInstances(profiles.map(toProfileRow), r, now);
  const newest = instances[0] ? profiles.find((p) => p.id === instances[0].id) : undefined;
  const latest: RoleProfileView | null =
    newest && instances[0]
      ? {
          ...instances[0],
          promptMd: newest.promptMd,
          tools: newest.tools,
          browser: newest.browser,
          limits: parseLimits(newest.limits),
          knowledgeSource: newest.knowledgeSource,
        }
      : null;

  return {
    card: roleCard(r, instances, knowledge),
    latest,
    instances,
    core: core.map((m) => ({ id: m.id, title: m.title, summary: m.summary, kind: m.kind, roles: m.roles, spaceKey: m.space?.key ?? null })),
    projects: projects.map((p) => ({ id: p.id, name: p.name, spaceKey: p.space.key })),
  };
}

/**
 * Xem trước agent của vai nhận kiến thức gì cho 1 việc (KEY-12) hoặc 1 dự án — đúng cách bộ chạy chọn (GET /memory/context), không ghi
 * nhật ký / không tăng số lần dùng. Bắt buộc 1 trong 2 (việc hoặc dự án): kiến thức lấy theo space của việc + dùng chung.
 */
export async function previewRoleContext(input: unknown): Promise<RolePreviewView> {
  const session = await requireTrainer();
  const { role, task, project } = parseInput(previewSchema, input);
  try {
    const ctx = await previewMemoryContext(session, { role, task, project });
    return { pinned: ctx.pinned, related: ctx.related, truncated: ctx.truncated };
  } catch (err) {
    if (err instanceof ActionError) throw new ActionError(previewErrorMessage(err.message, { task, project }));
    throw err;
  }
}
