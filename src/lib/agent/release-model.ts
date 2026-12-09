// Chờ phát hành → tự Done (docs/superpowers/specs/2026-11-20-work-stage-release-design.md mục 4). THUẦN — có test (release-model.test.ts).
// - Gộp code xong (ai:dang-gop → bước kế) → 1 lần gộp (work_item_merge) / repo hiệu lực của việc, releasedAt null.
// - Phát hành repo X lúc T (repo_release: deploy-prod.sh gọi POST /api/ops/released, hoặc người bấm "Đã phát hành bản này") → mọi lần
//   gộp repo X có mergedAt ≤ T và chưa phát hành → releasedAt = T.
// - Việc DONE khi CẢ bước AI = ai:xong VÀ mọi lần gộp đã phát hành. Việc không khai repo → không có lần gộp → Done ở ai:xong như cũ.

import { AI_STATES } from "./pipeline";
import { REPO_KEY_RE } from "./repo-model";
import { isClosedStatus } from "@/lib/work-item-status";

export const RELEASE_SOURCES = ["deploy", "manual"] as const;
export type ReleaseSource = (typeof RELEASE_SOURCES)[number];

export const RELEASE_REF_MAX = 100;
/** Mốc phát hành không được ở tương lai quá chừng này (lệch đồng hồ máy build ↔ server). */
export const RELEASE_FUTURE_SKEW_MS = 10 * 60_000;
/** Mốc phát hành cũ nhất nhận (1 bản build không dựng quá lâu như vậy). */
export const RELEASE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

/** Field lịch sử việc khi 1 repo của việc được phát hành ("Đã phát hành — arena-qms abc1234"). */
export const RELEASE_FIELD = "release";

/**
 * Bộ chạy Dev gộp xong: rời "Đang gộp" sang Xong hoặc bước NGƯỜI sau gộp (vd "Deploy dev"). Rời sang Đang code / Chờ duyệt code / Cần
 * người = gộp hỏng / kẹt → không có lần gộp.
 */
export function isMergeSuccess(from: string | null, to: string): boolean {
  return from === AI_STATES.MERGING && (to === AI_STATES.DONE || to === AI_STATES.HUMAN_STEP);
}

export interface MergeRow {
  repoKey: string;
  mergedAt: Date;
  releasedAt: Date | null;
}

/** Lần gộp được phát hành bởi bản phát hành repo `repoKey` lúc `cutoff`: cùng repo, chưa phát hành, gộp trước / đúng mốc. */
export function releasableBy<T extends MergeRow>(merges: readonly T[], repoKey: string, cutoff: Date): T[] {
  return merges.filter((m) => m.repoKey === repoKey && m.releasedAt === null && m.mergedAt.getTime() <= cutoff.getTime());
}

/** Việc đã phát hành hết: có ít nhất 1 lần gộp và mọi lần đã có releasedAt. */
export function allReleased(merges: readonly Pick<MergeRow, "releasedAt">[]): boolean {
  return merges.length > 0 && merges.every((m) => m.releasedAt !== null);
}

/** Còn lần gộp chưa phát hành → việc ở ai:xong phải chờ (giữ IN_PROGRESS). */
export function holdsForRelease(merges: readonly Pick<MergeRow, "releasedAt">[]): boolean {
  return merges.some((m) => m.releasedAt === null);
}

/**
 * Sau 1 lần phát hành, việc nào tự Done: đang chưa DONE, bước AI = ai:xong, và (sau khi đánh dấu) mọi lần gộp đã phát hành. Việc chưa tới
 * ai:xong (vd còn bước người "Deploy dev" sau gộp) → chưa Done; tới ai:xong sau thì Done ngay lúc đó (settleAiDone thấy đã phát hành).
 */
export function doneAfterRelease(item: { status: string; aiState: string | null; merges: readonly Pick<MergeRow, "releasedAt">[] }): boolean {
  return !isClosedStatus(item.status) && item.aiState === "ai:xong" && allReleased(item.merges);
}

export interface ReleaseInput {
  repo: string;
  ref: string | null;
  /** Mốc: lần gộp có mergedAt ≤ mốc được phát hành. Thiếu → lúc gọi. */
  releasedAt: Date;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Body POST /api/ops/released: `{ repo: "arena-qms", ref?: "<commit / tag>", releasedAt?: "<ISO>" }`. `releasedAt` = lúc BẮT ĐẦU build
 * (commit đã nằm trong bản build) — không gửi thì lấy `now`. Mốc ở tương lai (> 10 phút) hoặc cũ hơn 7 ngày → lỗi.
 */
export function parseReleaseBody(body: unknown, now: Date): ParseResult<ReleaseInput> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Body phải là JSON object" };
  const b = body as Record<string, unknown>;
  const unknownKey = Object.keys(b).find((k) => !["repo", "ref", "releasedAt"].includes(k));
  if (unknownKey) return { ok: false, error: `Trường lạ "${unknownKey}"` };
  if (typeof b.repo !== "string" || !REPO_KEY_RE.test(b.repo.trim().toLowerCase())) return { ok: false, error: "repo phải là key repo (vd ogs-os)" };
  const repo = b.repo.trim().toLowerCase();
  let ref: string | null = null;
  if (b.ref !== undefined && b.ref !== null) {
    if (typeof b.ref !== "string") return { ok: false, error: "ref phải là chuỗi (commit / tag)" };
    const r = b.ref.trim();
    if (r.length > RELEASE_REF_MAX || /[\u0000-\u001f\u007f]/.test(r)) return { ok: false, error: `ref tối đa ${RELEASE_REF_MAX} ký tự, 1 dòng` };
    ref = r || null;
  }
  let releasedAt = now;
  if (b.releasedAt !== undefined && b.releasedAt !== null) {
    if (typeof b.releasedAt !== "string" && typeof b.releasedAt !== "number") return { ok: false, error: "releasedAt phải là thời điểm ISO" };
    const at = new Date(b.releasedAt);
    if (Number.isNaN(at.getTime())) return { ok: false, error: "releasedAt không phải thời điểm hợp lệ" };
    if (at.getTime() > now.getTime() + RELEASE_FUTURE_SKEW_MS) return { ok: false, error: "releasedAt ở tương lai" };
    if (at.getTime() < now.getTime() - RELEASE_MAX_AGE_MS) return { ok: false, error: "releasedAt cũ hơn 7 ngày" };
    releasedAt = at;
  }
  return { ok: true, value: { repo, ref, releasedAt } };
}

/** Dòng lịch sử việc khi tự Done vì phát hành: "Đã phát hành — arena-qms abc1234". */
export function releasedHistoryText(releases: ReadonlyArray<{ repoKey: string; ref: string | null }>): string {
  const parts = releases.map((r) => (r.ref ? `${r.repoKey} ${shortRef(r.ref)}` : r.repoKey));
  return `Đã phát hành — ${parts.join(", ")}`;
}

/** Commit SHA dài → 7 ký tự đầu; tag / chuỗi khác giữ nguyên. */
export function shortRef(ref: string): string {
  return /^[0-9a-f]{12,40}$/i.test(ref) ? ref.slice(0, 7) : ref;
}

/** Repo hiệu lực của việc cần ghi lần gộp: key duy nhất, giữ thứ tự. */
export function mergeRepoKeys(effectiveKeys: readonly string[]): string[] {
  return [...new Set(effectiveKeys)];
}

// ---------- Trang "Chờ phát hành" ----------

export interface PendingMergeItem {
  workItemId: string;
  code: string | null;
  title: string;
  spaceId: string | null;
  mergedAt: Date;
  aiState: string | null;
  status: string;
}

export interface PendingRepoGroup {
  repoKey: string;
  repoName: string | null;
  /** Mới gộp trước. */
  items: PendingMergeItem[];
  lastRelease: { releasedAt: Date; ref: string | null; source: string } | null;
}

/** Nhóm việc chờ phát hành theo repo (repo có tên trước theo tên, rồi key); trong nhóm: gộp mới trước. */
export function groupPendingByRepo(
  rows: ReadonlyArray<PendingMergeItem & { repoKey: string }>,
  repoNames: ReadonlyMap<string, string>,
  lastReleases: ReadonlyMap<string, { releasedAt: Date; ref: string | null; source: string }>,
): PendingRepoGroup[] {
  const groups = new Map<string, PendingMergeItem[]>();
  for (const { repoKey, ...item } of rows) groups.set(repoKey, [...(groups.get(repoKey) ?? []), item]);
  return [...groups.entries()]
    .map(([repoKey, items]) => ({
      repoKey,
      repoName: repoNames.get(repoKey) ?? null,
      items: [...items].sort((a, b) => b.mergedAt.getTime() - a.mergedAt.getTime()),
      lastRelease: lastReleases.get(repoKey) ?? null,
    }))
    .sort((a, b) => (a.repoName ?? a.repoKey).localeCompare(b.repoName ?? b.repoKey, "vi"));
}

/**
 * Mốc của nút "Đã phát hành bản này": "all" = mọi việc gộp tới giờ (now); hoặc tới 1 việc cụ thể = mergedAt của việc đó (việc gộp sau
 * việc đó vẫn chờ). Việc không còn trong danh sách chờ → null.
 */
export function manualCutoff(items: readonly Pick<PendingMergeItem, "workItemId" | "mergedAt">[], upTo: string | null, now: Date): Date | null {
  if (upTo === null) return now;
  const hit = items.find((i) => i.workItemId === upTo);
  return hit ? hit.mergedAt : null;
}
