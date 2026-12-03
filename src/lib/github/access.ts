import "server-only";
import { db } from "@/lib/db";
import { canAccessSpace } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { decideRepoAccess } from "@/lib/github/model";

// Ai được đọc code repo GitHub qua Ogs OS (quyết định ở decideRepoAccess — model.ts, có test):
//  1. Repo ĐANG BẬT trong agent_repo (trang Users → Agent AI → Repos): MỌI người dùng OS đã kết nối đều đọc được. Bật / tắt / thêm
//     repo ở trang đó là có hiệu lực ngay, không cần SQL.
//  2. Repo khác: chỉ khi có dòng github_repo_link — thành viên space đọc được; dòng có security level thì chỉ thành viên level đó.
// Repo không thuộc 1 trong 2 → không ai đọc được (kể cả admin).

export interface ReadableSpaceLink {
  spaceKey: string;
  spaceName: string;
  securityLevel: string | null;
}

export interface ReadableRepo {
  githubRepo: string;
  /** Repo đang bật trong agent_repo → mọi người đọc được. */
  openToAll: boolean;
  /** Các space đã nối (github_repo_link) mà người này đọc được. */
  spaces: ReadableSpaceLink[];
}

async function levelMemberships(userId: string, levelIds: string[]): Promise<Set<string>> {
  if (levelIds.length === 0) return new Set();
  const rows = await db.securityLevelMember.findMany({
    where: { userId, securityLevelId: { in: levelIds } },
    select: { securityLevelId: true },
  });
  return new Set(rows.map((r) => r.securityLevelId));
}

const LINK_SELECT = {
  githubRepo: true,
  securityLevelId: true,
  securityLevel: { select: { name: true } },
  space: { select: { id: true, key: true, name: true } },
} as const;

type LinkRow = { githubRepo: string; securityLevelId: string | null; securityLevel: { name: string } | null; space: { id: string; key: string; name: string } };

/** Mỗi dòng nối + người này có qua được không (space đọc được, là thành viên security level nếu có). */
async function evaluateLinks(session: AuthSession, links: LinkRow[]) {
  const spaceOk = new Map<string, boolean>();
  for (const id of new Set(links.map((l) => l.space.id))) spaceOk.set(id, await canAccessSpace(session, id, "read"));
  const members = await levelMemberships(
    session.user.id,
    [...new Set(links.map((l) => l.securityLevelId).filter((id): id is string => id !== null))],
  );
  return links.map((l) => ({
    link: l,
    securityLevelId: l.securityLevelId,
    spaceReadable: spaceOk.get(l.space.id) === true,
    levelMember: l.securityLevelId !== null && members.has(l.securityLevelId),
  }));
}

/** Repo người này đọc được code: repo agent đang bật (mọi người) + repo nối space họ qua được. Theo tên repo. */
export async function listReadableRepos(session: AuthSession): Promise<ReadableRepo[]> {
  const [openRows, links] = await Promise.all([
    db.agentRepo.findMany({ where: { active: true }, select: { githubRepo: true } }),
    db.githubRepoLink.findMany({ orderBy: { githubRepo: "asc" }, select: LINK_SELECT }),
  ]);
  const byRepo = new Map<string, ReadableRepo>();
  const entry = (name: string) => {
    const key = name.toLowerCase();
    const found = byRepo.get(key) ?? { githubRepo: name, openToAll: false, spaces: [] };
    byRepo.set(key, found);
    return found;
  };
  for (const r of openRows) entry(r.githubRepo).openToAll = true;
  for (const e of await evaluateLinks(session, links)) {
    if (!decideRepoAccess(false, [e])) continue;
    entry(e.link.githubRepo).spaces.push({ spaceKey: e.link.space.key, spaceName: e.link.space.name, securityLevel: e.link.securityLevel?.name ?? null });
  }
  return [...byRepo.values()].sort((a, b) => a.githubRepo.localeCompare(b.githubRepo));
}

/** Kiểm 1 repo cụ thể. Không có / không quyền → cùng 1 câu (không lộ repo người đó không xem được). */
export async function assertRepoReadable(session: AuthSession, githubRepo: string): Promise<void> {
  const byName = { equals: githubRepo, mode: "insensitive" as const };
  const open = await db.agentRepo.findFirst({ where: { active: true, githubRepo: byName }, select: { id: true } });
  if (open) return;
  const links = await db.githubRepoLink.findMany({ where: { githubRepo: byName }, select: LINK_SELECT });
  if (!decideRepoAccess(false, await evaluateLinks(session, links))) throw new RepoDeniedError(githubRepo);
}

export class RepoDeniedError extends Error {
  constructor(repo: string) {
    super(`Không có repo "${repo}" hoặc bạn không đọc được code repo này`);
  }
}
