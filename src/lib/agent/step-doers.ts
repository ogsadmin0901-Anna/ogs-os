import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { humanUserWhere } from "@/lib/system-users";
import { workflowForRef } from "@/lib/agent/workflow";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { effectiveBuiltin, type DoerDirectory, type EffectiveStepView, type StepDoer } from "@/lib/agent/workflow-model";

// Người làm từng bước của quy trình (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 4) — phần đọc DB: danh bạ
// bot / người còn hoạt động (kiểm khi lưu, ô chọn trên màn sửa), người duyệt code được chỉ định của 1 việc (owner Q1: THAY người phụ
// trách), tên bot / người cho task detail `workflow.order`. Luật thuần: workflow-model.ts (doerProblem), code-review-rule.ts.

type Db = typeof db | Prisma.TransactionClient;

/** Bot đang dùng được: có token chưa thu hồi, chưa hết hạn, user chưa khoá. */
const activeBotWhere = (now: Date): Prisma.UserWhereInput => ({
  locked: false,
  agentTokens: { some: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } },
});

/** Người thật chưa khoá (không phải bot / tài khoản hệ thống). */
const activePersonWhere = (): Prisma.UserWhereInput => ({ ...humanUserWhere(), locked: false, agentTokens: { none: {} } });

/** Danh bạ người làm: bot đang hoạt động + vai theo hồ sơ vai mới nhất; người thật chưa khoá. */
export async function loadDoerDirectory(client: Db = db): Promise<DoerDirectory> {
  const now = new Date();
  const [bots, people] = await Promise.all([
    client.user.findMany({
      where: activeBotWhere(now),
      orderBy: { name: "asc" },
      select: { id: true, name: true, agentRoleProfiles: { orderBy: { reportedAt: "desc" }, take: 1, select: { role: true } } },
    }),
    client.user.findMany({ where: activePersonWhere(), orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return {
    bots: new Map(bots.map((b) => [b.id, { name: b.name, role: b.agentRoleProfiles[0]?.role ?? null }])),
    people: new Map(people.map((p) => [p.id, { name: p.name }])),
  };
}

/** `personId` nếu là người thật còn làm việc; khoá / bot / không có → null (rơi về luật người phụ trách việc). */
export async function activePerson(personId: string | null | undefined, client: Db = db): Promise<string | null> {
  if (!personId) return null;
  const row = await client.user.findFirst({ where: { id: personId, ...activePersonWhere() }, select: { id: true } });
  return row?.id ?? null;
}

/** Các id trong `ids` là người thật còn làm việc (1 truy vấn). */
export async function activePeople(ids: readonly (string | null | undefined)[], client: Db = db): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Set();
  const rows = await client.user.findMany({ where: { id: { in: wanted }, ...activePersonWhere() }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** Người duyệt code được chỉ định của việc (quy trình hiệu lực, bước "Người duyệt code") — còn làm việc; không có → null. */
export async function designatedApproverOf(ref: TaskRef, client: Db = db): Promise<string | null> {
  const wf = await workflowForRef(client, ref);
  return activePerson(effectiveBuiltin(wf, "approve").doer.personId, client);
}

/** Tên user theo id (bot / người). */
export async function userNames(ids: readonly (string | null | undefined)[], client: Db = db): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const rows = await client.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

export interface StepDoerView extends StepDoer {
  botName?: string | null;
  personName?: string | null;
}

export interface StepView extends Omit<EffectiveStepView, "doer"> {
  doer: StepDoerView;
}

/** Bước + tên bot / người làm (task detail `workflow.order`, GET /workflows `order`). */
export async function withDoerNames(order: readonly EffectiveStepView[], client: Db = db): Promise<StepView[]> {
  const names = await userNames(order.flatMap((s) => [s.doer.botId, s.doer.personId]), client);
  return order.map((s) => ({
    ...s,
    doer: {
      ...s.doer,
      ...(s.doer.botId !== undefined ? { botName: s.doer.botId ? (names.get(s.doer.botId) ?? null) : null } : {}),
      ...(s.doer.personId !== undefined ? { personName: s.doer.personId ? (names.get(s.doer.personId) ?? null) : null } : {}),
    },
  }));
}
