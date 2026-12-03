import { parseTaskCode } from "./pipeline";

// Hàng chờ gộp code (arena-agent dev-merge.ts): mỗi repo chỉ 1 việc được gộp vào nhánh dev tại 1 thời điểm, giữa MỌI bot Dev (mỗi bot
// 1 user Linux — khoá file trên máy không dùng chung được). OS giữ "lượt gộp" của từng repo: bảng agent_merge_lease (1 dòng / repo),
// người giữ = MÃ VIỆC (bot nào làm tiếp việc đó cũng gia hạn được — vd sau khi Review soát phần gộp), có hạn (bot chết → hết hạn là repo
// tự mở lại). THUẦN — có test (merge-queue-model.test.ts); phần ghi DB: merge-queue.ts.

/** Thời hạn 1 lần giữ / gia hạn (giây): bộ chạy xin theo bước (gộp + lệnh kiểm ~30 phút, chờ Review soát ~1 giờ). */
export const MERGE_LEASE_TTL_SEC = { min: 60, max: 3_600, fallback: 1_800 } as const;
/** Việc đụng nhiều repo (web + app…) xin cùng lúc tối đa chừng này repo. */
export const MERGE_LEASE_MAX_REPOS = 10;

const REPO_SLUG = /^[A-Za-z0-9_.-]{1,60}\/[A-Za-z0-9_.-]{1,79}$/;

export interface MergeLeaseInput {
  /** owner/repo viết thường, không trùng, xếp thứ tự (mọi bot xin cùng thứ tự). */
  repos: string[];
  /** Mã việc chuẩn hoá ("EXC-12"). */
  code: string;
  ttlSec: number;
}

function repoSlug(raw: unknown): string {
  if (typeof raw !== "string" || !REPO_SLUG.test(raw.trim()) || raw.includes("..")) {
    throw new Error(`repo "${String(raw).slice(0, 80)}" không hợp lệ (dạng owner/repo)`);
  }
  return raw.trim().toLowerCase();
}

function ttl(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return MERGE_LEASE_TTL_SEC.fallback;
  return Math.min(MERGE_LEASE_TTL_SEC.max, Math.max(MERGE_LEASE_TTL_SEC.min, Math.round(raw)));
}

/** Body của POST / DELETE /merge-queue → dữ liệu đã kiểm. Sai → Error (route trả 400). THUẦN. */
export function parseMergeLeaseBody(body: Record<string, unknown>, opts: { withTtl: boolean }): MergeLeaseInput {
  if (!Array.isArray(body.repos) || body.repos.length === 0) throw new Error('Thiếu "repos" (danh sách owner/repo)');
  if (body.repos.length > MERGE_LEASE_MAX_REPOS) throw new Error(`Tối đa ${MERGE_LEASE_MAX_REPOS} repo mỗi lần`);
  const repos = [...new Set(body.repos.map(repoSlug))].sort();
  const parsed = typeof body.code === "string" ? parseTaskCode(body.code) : null;
  if (!parsed) throw new Error('Thiếu / sai "code" (mã việc dạng KEY-12)');
  return { repos, code: `${parsed.key}-${parsed.number}`, ttlSec: opts.withTtl ? ttl(body.ttlSec) : 0 };
}

/**
 * Repo xin lượt mà KHÔNG thuộc việc (`taskRepos` = owner/repo viết thường của các repo việc khai — work_item.repoKeys). Việc chưa khai
 * repo nào (bộ chạy dùng repo mặc định cũ) → không chặn. THUẦN.
 */
export function reposOutsideTask(requested: readonly string[], taskRepos: readonly string[]): string[] {
  if (taskRepos.length === 0) return [];
  const own = new Set(taskRepos.map((r) => r.toLowerCase()));
  return requested.filter((r) => !own.has(r.toLowerCase()));
}

export interface LeaseRow {
  repo: string;
  holderCode: string;
  expiresAt: Date;
}

export interface BusyView {
  held: false;
  repo: string;
  holder: { code: string; name: string | null; expiresAt: string; secondsLeft: number };
}

/** Trả lời khi repo đang có việc khác giữ lượt gộp. THUẦN. */
export function busyView(row: LeaseRow, holderName: string | null, now: Date): BusyView {
  const secondsLeft = Math.max(0, Math.round((row.expiresAt.getTime() - now.getTime()) / 1000));
  return { held: false, repo: row.repo, holder: { code: row.holderCode, name: holderName, expiresAt: row.expiresAt.toISOString(), secondsLeft } };
}
