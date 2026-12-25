import "server-only";
import { db } from "@/lib/db";
import { absoluteUrl } from "@/lib/discussion/model";
import type { AuthSession } from "@/lib/require-auth";
import { buildWeek } from "@/lib/agent/week";
import { getAgentProject, listAgentProjects } from "@/lib/agent/projects";
import { projectSubject } from "@/lib/mcp/get-context";
import { GOAL_STATUSES, type GoalStatus } from "@/lib/goal-status";
import { getGoalTree } from "@/actions/goals";
import { ToolInputError, optBool, optString, type ToolArgs } from "@/lib/mcp/tool-defs";
import {
  filterWeek,
  goalRows,
  includesFolded,
  planStatusLabel,
  PROJECTS_MAX,
} from "@/lib/mcp/overview-model";

// Xử lý công cụ "nhìn tổng quan" của connector MCP (đợt 4 — 2026-11-28, khai ở overview-model.ts). Chạy TRONG runAsMcpUser như
// tools.ts: mọi hàm gọi lại server action / hàm đọc có sẵn của Web và bot (cùng luật quyền), file này chỉ lọc + gọt dữ liệu. Chỉ đọc.

type Handler = (session: AuthSession, args: ToolArgs) => Promise<unknown>;

const osUrl = (path: string): string => absoluteUrl(process.env.MCP_PUBLIC_URL || process.env.NEXTAUTH_URL, path);

async function myUsername(session: AuthSession): Promise<string | null> {
  return (await db.user.findUnique({ where: { id: session.user.id }, select: { username: true } }))?.username ?? null;
}

/** username → tên hiển thị (1 truy vấn cho cả danh sách). */
async function namesByUsername(usernames: readonly (string | null)[]): Promise<Map<string, string>> {
  const list = [...new Set(usernames.filter((u): u is string => !!u))];
  if (list.length === 0) return new Map();
  const rows = await db.user.findMany({ where: { username: { in: list } }, select: { username: true, name: true } });
  return new Map(rows.flatMap((r) => (r.username ? [[r.username, r.name] as const] : [])));
}

export const OVERVIEW_HANDLERS: Record<string, Handler> = {
  // Đúng số Calendar → Toàn đội / Theo sản phẩm (lib/agent/week.ts gọi lại server action của Calendar dưới quyền người dùng).
  week_progress: async (_session, args) =>
    filterWeek(await buildWeek(), { product: optString(args, "product", 100), person: optString(args, "person", 100) }),

  list_projects: async (session, args) => {
    const spaceKey = optString(args, "space", 10)?.toUpperCase();
    const q = optString(args, "q", 160);
    const mine = optBool(args, "mine");
    const me = mine ? await myUsername(session) : null;
    const rows = (await listAgentProjects(session, { mine: false })).filter(
      (p) =>
        (!spaceKey || p.spaceKey === spaceKey) &&
        (!q || includesFolded(p.name, q)) &&
        (!mine || p.memberIds.includes(session.user.id) || (me !== null && p.ownerUsername === me)),
    );
    const names = await namesByUsername(rows.map((p) => p.ownerUsername));
    return {
      count: rows.length,
      projects: rows.slice(0, PROJECTS_MAX).map((p) => ({
        id: p.id,
        name: p.name,
        space: p.spaceKey,
        product: p.productName,
        pic: p.ownerUsername ? (names.get(p.ownerUsername) ?? p.ownerUsername) : null,
        start: p.startDate,
        end: p.endDate,
        epics: p.epicCount,
        targets: p.targetCount,
        plan: planStatusLabel(p.planStatus),
        private: p.visibility === "PRIVATE",
        url: p.url,
      })),
    };
  },

  get_project: async (session, args) => {
    const subject = await projectSubject(session, optString(args, "project", 160) ?? "");
    if (!subject.projectId) throw new ToolInputError("Không tìm thấy dự án");
    const p = await getAgentProject(session, subject.projectId);
    const names = await namesByUsername([p.ownerUsername, ...p.epics.flatMap((e) => e.stories.map((s) => s.assigneeUsername))]);
    const nameOf = (u: string | null) => (u ? (names.get(u) ?? u) : null);
    return {
      id: p.id,
      name: p.name,
      space: p.spaceKey,
      url: p.url,
      goal: p.goalNote,
      start: p.startDate,
      end: p.endDate,
      product: p.product?.name ?? null,
      pic: nameOf(p.ownerUsername),
      plan: planStatusLabel(p.planStatus),
      plan_note: p.planNote,
      plan_file: p.planFile?.name ?? null,
      targets: p.targets.map((t) => ({ name: t.name, unit: t.unit, target: t.target, actual: t.actual, status: t.status })),
      epics: p.epics.map((e) => ({
        code: e.code,
        title: e.title,
        status: e.status,
        items: e.stories.map((s) => ({
          code: s.code,
          title: s.title,
          type: s.type,
          status: s.status,
          assignee: nameOf(s.assigneeUsername),
          assignee_username: s.assigneeUsername,
          sprint: s.sprint,
        })),
      })),
    };
  },

  list_goals: async (_session, args) => {
    const rawStatus = optString(args, "status", 20)?.toUpperCase();
    if (rawStatus && !(GOAL_STATUSES as readonly string[]).includes(rawStatus)) {
      throw new ToolInputError(`"status" chỉ nhận: ${GOAL_STATUSES.join(", ")}`);
    }
    // getGoalTree kiểm quyền xem Goals như trang /goals (OGS-267: chỉ tài khoản CEO có goals.view; bot luôn bị chặn) — không được → ActionError,
    // model báo lại.
    const tree = await getGoalTree();
    return goalRows(
      tree,
      {
        q: optString(args, "q", 160),
        product: optString(args, "product", 100),
        status: rawStatus as GoalStatus | undefined,
        includeClosed: optBool(args, "include_closed"),
      },
      (id) => osUrl(`/goals/${id}`),
    );
  },
};
