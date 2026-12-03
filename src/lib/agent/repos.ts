import "server-only";
import { db } from "@/lib/db";
import type { AgentRepoRow } from "@/lib/agent/repo-model";

// Đọc danh sách repo (bảng agent_repo) cho API agent + panel việc. Thiết kế: docs/superpowers/specs/2026-11-10-multi-repo-agents-design.md.
// Repo dùng chung cho mọi space: KHÔNG đọc cột defaultSpaceIds (còn trong DB, bỏ qua) — repo của việc chỉ lấy từ work_item.repoKeys.

const REPO_ROW_SELECT = {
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
} as const;

export interface RepoRegistry {
  /** Mọi hàng (cả đã tắt — resolveTaskRepos tự bỏ hàng tắt). */
  rows: AgentRepoRow[];
}

/** Toàn bộ danh sách repo. Ít hàng (vài chục) — đọc hết mỗi lần. */
export async function loadRepoRegistry(): Promise<RepoRegistry> {
  const rows = await db.agentRepo.findMany({ orderBy: { key: "asc" }, select: REPO_ROW_SELECT });
  return { rows };
}
