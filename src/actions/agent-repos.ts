"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import {
  REPO_KINDS,
  RepoInputError,
  findNeedsCycle,
  parseRepoInput,
  readPreview,
  type RepoInput,
  type RepoKind,
  type RepoPreview,
} from "@/lib/agent/repo-model";

// Users → Agent AI → Repo (/users/agents/repos): danh sách repo của công ty mà agent được làm (bảng agent_repo — thiết kế
// docs/superpowers/specs/2026-11-10-multi-repo-agents-design.md). CHỈ ADMIN hệ thống, như Training. Kiểm dữ liệu: parseRepoInput
// (thuần, có test) — chặn token / mật khẩu thật; ở đây kiểm thêm với DB: trùng key, repo "chạy sau" có + đang bật + không vòng.
// Repo dùng chung cho mọi space (chủ hệ thống chốt): KHÔNG còn "space mặc định" — cột defaultSpaceIds giữ trong DB nhưng không đọc /
// không ghi; Agent PO đề xuất repo cho từng US, người duyệt plan chọn / sửa. Xoá chỉ khi không việc nào chọn repo (work_item.repoKeys) và không repo nào chạy sau nó — còn thì tắt. Bot đọc qua
// GET /api/agent/v1/repos (chỉ repo đang bật).

const PAGE = "/users/agents/settings";

async function requireRepoAdmin(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError("Chỉ Admin mới quản lý repo cho agent");
  return session;
}

/** 1 repo trên màn hình quản lý. */
export interface AgentRepoAdminItem {
  id: string;
  key: string;
  githubRepo: string;
  name: string;
  kind: RepoKind;
  description: string;
  baseBranch: string;
  /** Mỗi dòng 1 lệnh. */
  installCommands: string;
  checkCommands: string;
  allowedDomains: string[];
  preview: RepoPreview | null;
  active: boolean;
  /** Số việc đang chọn repo này (work_item.repoKeys). */
  taskCount: number;
  updatedAt: string;
}

export interface AgentRepoAdminList {
  repos: AgentRepoAdminItem[];
}

const ADMIN_SELECT = {
  id: true,
  key: true,
  githubRepo: true,
  name: true,
  kind: true,
  description: true,
  baseBranch: true,
  installCommands: true,
  checkCommands: true,
  allowedDomains: true,
  preview: true,
  active: true,
  updatedAt: true,
} satisfies Prisma.AgentRepoSelect;

type AdminRow = Prisma.AgentRepoGetPayload<{ select: typeof ADMIN_SELECT }>;

function toItem(row: AdminRow, taskCount: number): AgentRepoAdminItem {
  return {
    id: row.id,
    key: row.key,
    githubRepo: row.githubRepo,
    name: row.name,
    kind: (REPO_KINDS as readonly string[]).includes(row.kind) ? (row.kind as RepoKind) : "other",
    description: row.description,
    baseBranch: row.baseBranch,
    installCommands: row.installCommands,
    checkCommands: row.checkCommands,
    allowedDomains: row.allowedDomains,
    preview: readPreview(row.preview),
    active: row.active,
    taskCount,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function parse(input: unknown): RepoInput {
  try {
    return parseRepoInput(input);
  } catch (err) {
    if (err instanceof RepoInputError) throw new ActionError(err.message);
    throw err;
  }
}

function toData(data: RepoInput) {
  return {
    ...data,
    // Cột Json? : null của JS phải ghi bằng DbNull (SQL NULL = không chạy thử được).
    preview: data.preview ? (data.preview as unknown as Prisma.InputJsonObject) : Prisma.DbNull,
  };
}

/**
 * Số việc đang chọn từng key (chỉ key có việc). Không đếm việc Riêng tư (OGS-175) và việc đã xoá mềm (OGS-374) — SQL thô không qua bộ lọc
 * của `db`.
 */
async function taskCountsByKey(): Promise<Map<string, number>> {
  const rows = await db.$queryRaw<{ key: string; n: number }[]>`
    SELECT k AS "key", count(*)::int AS "n"
    FROM "work_item", unnest("repoKeys") AS k
    WHERE cardinality("repoKeys") > 0 AND "is_private" = false AND "deleted_at" IS NULL
    GROUP BY k`;
  return new Map(rows.map((r) => [r.key, r.n]));
}

function countTasks(key: string): Promise<number> {
  return db.workItem.count({ where: { repoKeys: { has: key } } });
}

/** Key các repo khác (trừ `exceptId`) đang "chạy sau" `key`; `activeOnly` = chỉ repo đang bật. */
async function reposNeeding(key: string, exceptId: string, activeOnly = false): Promise<string[]> {
  const rows = await db.agentRepo.findMany({
    where: { id: { not: exceptId }, ...(activeOnly && { active: true }) },
    select: { key: true, preview: true },
  });
  return rows.filter((r) => readPreview(r.preview)?.needs.includes(key)).map((r) => r.key);
}

async function assertKeyFree(key: string, selfId: string | null): Promise<void> {
  const other = await db.agentRepo.findUnique({ where: { key }, select: { id: true } });
  if (other && other.id !== selfId) throw new ActionError(`Đã có repo key "${key}" — đặt key khác`);
}

/** Repo "chạy sau" có trong danh sách, đang bật (nếu repo này bật) và không tạo vòng. */
async function assertRefs(data: RepoInput, selfId: string | null): Promise<void> {
  const needs = data.preview?.needs ?? [];
  if (needs.length === 0) return;
  const others = await db.agentRepo.findMany({
    where: selfId ? { id: { not: selfId } } : {},
    select: { key: true, active: true, preview: true },
  });
  const byKey = new Map(others.map((o) => [o.key, o]));
  for (const k of needs) {
    const dep = byKey.get(k);
    if (!dep) throw new ActionError(`Chưa có repo "${k}" trong danh sách — thêm repo đó trước`);
    if (data.active && !dep.active) throw new ActionError(`Repo "${k}" đang tắt — bật lên trước khi chọn ở Chạy sau repo`);
  }
  const cycle = findNeedsCycle(data.key, needs, others);
  if (cycle) throw new ActionError(`Chạy sau repo bị vòng: ${cycle.join(" → ")} — bỏ bớt 1 repo`);
}

function rethrowDuplicateKey(key: string) {
  return (err: unknown): never => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ActionError(`Đã có repo key "${key}" — đặt key khác`);
    }
    throw err;
  };
}

async function loadRow(id: string): Promise<AdminRow> {
  const row = await db.agentRepo.findUnique({ where: { id }, select: ADMIN_SELECT });
  if (!row) throw new ActionError("Repo không còn — tải lại trang");
  return row;
}

// ---------- Đọc ----------

export async function listAgentRepos(): Promise<AgentRepoAdminList> {
  await requireRepoAdmin();
  const [rows, counts] = await Promise.all([
    db.agentRepo.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }, { key: "asc" }], select: ADMIN_SELECT }),
    taskCountsByKey(),
  ]);
  return { repos: rows.map((r) => toItem(r, counts.get(r.key) ?? 0)) };
}

// ---------- Ghi ----------

export async function createAgentRepo(input: unknown): Promise<AgentRepoAdminItem> {
  await requireRepoAdmin();
  const data = parse(input);
  await assertKeyFree(data.key, null);
  await assertRefs(data, null);
  const row = await db.agentRepo.create({ data: toData(data), select: ADMIN_SELECT }).catch(rethrowDuplicateKey(data.key));
  revalidatePath(PAGE);
  return toItem(row, 0);
}

/** Sửa repo. Đổi key chỉ khi chưa việc nào chọn repo và không repo nào chạy sau nó (key là thứ việc / bộ chạy trỏ tới). */
export async function updateAgentRepo(id: string, input: unknown): Promise<AgentRepoAdminItem> {
  await requireRepoAdmin();
  const repoId = assertId(id, "Mã repo");
  const data = parse(input);
  const current = await loadRow(repoId);
  if (data.key !== current.key) {
    await assertKeyFree(data.key, repoId);
    const used = await countTasks(current.key);
    if (used > 0) throw new ActionError(`${used} việc đang chọn repo "${current.key}" — không đổi key được (thêm repo mới rồi tắt repo này)`);
    const dependents = await reposNeeding(current.key, repoId);
    if (dependents.length > 0) throw new ActionError(`Repo ${dependents.join(", ")} chạy sau "${current.key}" — bỏ ở đó trước khi đổi key`);
  }
  if (current.active && !data.active) {
    const dependents = await reposNeeding(current.key, repoId, true);
    if (dependents.length > 0) throw new ActionError(`Repo ${dependents.join(", ")} đang chạy sau repo này — tắt hoặc bỏ ở đó trước`);
  }
  await assertRefs(data, repoId);
  const row = await db.agentRepo
    .update({ where: { id: repoId }, data: toData(data), select: ADMIN_SELECT })
    .catch(rethrowDuplicateKey(data.key));
  revalidatePath(PAGE);
  return toItem(row, await countTasks(row.key));
}

/** Bật / tắt. Tắt = agent không thấy repo nữa (việc đã chọn repo này bỏ qua nó). */
export async function setAgentRepoActive(id: string, active: unknown): Promise<AgentRepoAdminItem> {
  await requireRepoAdmin();
  const repoId = assertId(id, "Mã repo");
  if (typeof active !== "boolean") throw new ActionError("Bật / tắt không hợp lệ");
  const current = await loadRow(repoId);
  if (current.active === active) return toItem(current, await countTasks(current.key));
  if (active) {
    // Bật lại: repo nó chạy sau phải đang bật.
    const needs = readPreview(current.preview)?.needs ?? [];
    if (needs.length > 0) {
      const on = await db.agentRepo.findMany({ where: { key: { in: needs }, active: true }, select: { key: true } });
      const off = needs.filter((k) => !on.some((r) => r.key === k));
      if (off.length > 0) throw new ActionError(`Repo này chạy sau ${off.join(", ")} — bật ${off.length > 1 ? "các repo đó" : "repo đó"} trước`);
    }
  } else {
    const dependents = await reposNeeding(current.key, repoId, true);
    if (dependents.length > 0) throw new ActionError(`Repo ${dependents.join(", ")} đang chạy sau repo này — tắt hoặc bỏ ở đó trước`);
  }
  const row = await db.agentRepo.update({ where: { id: repoId }, data: { active }, select: ADMIN_SELECT });
  revalidatePath(PAGE);
  return toItem(row, await countTasks(row.key));
}

/** Xoá hẳn — chỉ khi không việc nào chọn repo và không repo nào chạy sau nó. Còn thì tắt. */
export async function deleteAgentRepo(id: string): Promise<void> {
  await requireRepoAdmin();
  const repoId = assertId(id, "Mã repo");
  const current = await loadRow(repoId);
  const used = await countTasks(current.key);
  if (used > 0) throw new ActionError(`${used} việc đang chọn repo này — không xoá được, tắt repo thay vì xoá`);
  const dependents = await reposNeeding(current.key, repoId);
  if (dependents.length > 0) throw new ActionError(`Repo ${dependents.join(", ")} chạy sau repo này — bỏ ở đó trước khi xoá`);
  await db.agentRepo.delete({ where: { id: repoId } });
  revalidatePath(PAGE);
}
