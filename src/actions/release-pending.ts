"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { AI_LABEL_PREFIX, currentAiState } from "@/lib/agent/pipeline";
import { REPO_KEY_RE } from "@/lib/agent/repo-model";
import { RELEASE_REF_MAX, groupPendingByRepo, manualCutoff, type PendingMergeItem } from "@/lib/agent/release-model";
import { releaseRepo } from "@/lib/agent/release";
import { workStage } from "@/lib/work-stage-model";
import { RELEASES_PATH } from "@/lib/agent-training/hub";

// Users → Agent AI → Chờ phát hành (/users/agents/releases — docs/superpowers/specs/2026-11-20-work-stage-release-design.md mục 4.2):
// việc agent đã gộp code nhưng chưa lên production, nhóm theo repo; mỗi nhóm có nút "Đã phát hành bản này" (mọi việc gộp tới giờ, hoặc
// tới 1 việc cụ thể) → repo_release source "manual". Dùng cho repo không có script deploy gọi POST /api/ops/released (app điện thoại, web
// khách…). Quyền như tab Repo: CHỈ ADMIN hệ thống (actions/agent-repos.ts requireRepoAdmin).

async function requireReleaseAdmin(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError("Chỉ Admin mới đánh dấu phát hành");
  return session;
}

/** 1 việc chờ phát hành trên màn hình (ngày giờ dạng ISO để qua ranh giới server → client). */
export interface PendingReleaseItemView {
  workItemId: string;
  code: string | null;
  title: string;
  href: string | null;
  mergedAt: string;
  /** Giai đoạn (Chờ phát hành / Chờ duyệt…) — việc còn bước người sau gộp thì chưa tự Done khi phát hành. */
  stageLabel: string | null;
  status: string;
}

export interface PendingReleaseGroupView {
  repoKey: string;
  repoName: string | null;
  items: PendingReleaseItemView[];
  lastRelease: { releasedAt: string; ref: string | null; source: string } | null;
}

/** Lần gộp chưa phát hành (mọi repo) + tên repo + lần phát hành gần nhất từng repo. */
async function loadPending() {
  const rows = await db.workItemMerge.findMany({
    where: { releasedAt: null },
    orderBy: { mergedAt: "desc" },
    take: 500,
    select: {
      repoKey: true,
      mergedAt: true,
      workItem: {
        select: {
          id: true,
          title: true,
          status: true,
          spaceId: true,
          taskNumber: true,
          space: { select: { key: true } },
          labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
        },
      },
    },
  });
  const keys = [...new Set(rows.map((r) => r.repoKey))];
  const [repos, releases] = await Promise.all([
    db.agentRepo.findMany({ where: { key: { in: keys } }, select: { key: true, name: true } }),
    db.repoRelease.findMany({
      where: { repoKey: { in: keys } },
      orderBy: { releasedAt: "desc" },
      distinct: ["repoKey"],
      select: { repoKey: true, releasedAt: true, ref: true, source: true },
    }),
  ]);
  const items: (PendingMergeItem & { repoKey: string })[] = rows.map((r) => ({
    repoKey: r.repoKey,
    workItemId: r.workItem.id,
    code: r.workItem.space && r.workItem.taskNumber != null ? `${r.workItem.space.key}-${r.workItem.taskNumber}` : null,
    title: r.workItem.title,
    spaceId: r.workItem.spaceId,
    mergedAt: r.mergedAt,
    aiState: currentAiState(r.workItem.labels.map((l) => l.name)),
    status: r.workItem.status,
  }));
  return groupPendingByRepo(
    items,
    new Map(repos.map((r) => [r.key, r.name])),
    new Map(releases.map((r) => [r.repoKey, { releasedAt: r.releasedAt, ref: r.ref, source: r.source }])),
  );
}

export async function listPendingReleases(): Promise<PendingReleaseGroupView[]> {
  await requireReleaseAdmin();
  const groups = await loadPending();
  return groups.map((g) => ({
    repoKey: g.repoKey,
    repoName: g.repoName,
    lastRelease: g.lastRelease && { ...g.lastRelease, releasedAt: g.lastRelease.releasedAt.toISOString() },
    items: g.items.map((i) => ({
      workItemId: i.workItemId,
      code: i.code,
      title: i.title,
      href: i.spaceId ? `/spaces/${i.spaceId}/work-items/${i.workItemId}` : null,
      mergedAt: i.mergedAt.toISOString(),
      // Việc người đã tự bấm Done thì không cần nhắc giai đoạn (phát hành chỉ ghi lịch sử).
      stageLabel: i.status === "DONE" ? null : (workStage({ status: i.status, aiState: i.aiState, releasePending: true })?.label ?? null),
      status: i.status,
    })),
  }));
}

export interface MarkReleasedResult {
  merges: number;
  done: string[];
  waiting: string[];
}

/**
 * "Đã phát hành bản này" cho repo `repoKey`: `upTo` null = mọi việc gộp tới giờ; id việc = tới việc đó (mốc = lúc việc đó gộp — việc gộp
 * sau vẫn chờ). `ref` tuỳ chọn (phiên bản / commit). Việc đã ai:xong + mọi repo phát hành → Done + lịch sử + thông báo người phụ trách.
 */
export async function markRepoReleased(input: { repoKey: unknown; upTo?: unknown; ref?: unknown }): Promise<MarkReleasedResult> {
  const session = await requireReleaseAdmin();
  const repoKey = typeof input.repoKey === "string" ? input.repoKey.trim().toLowerCase() : "";
  if (!REPO_KEY_RE.test(repoKey)) throw new ActionError("Repo không hợp lệ");
  const upTo = input.upTo == null || input.upTo === "" ? null : input.upTo;
  if (upTo !== null && (typeof upTo !== "string" || !isId(upTo))) throw new ActionError("Việc mốc không hợp lệ");
  let ref: string | null = null;
  if (input.ref != null && input.ref !== "") {
    if (typeof input.ref !== "string" || input.ref.trim().length > RELEASE_REF_MAX || /[\u0000-\u001f\u007f]/.test(input.ref)) {
      throw new ActionError(`Phiên bản / commit tối đa ${RELEASE_REF_MAX} ký tự, 1 dòng`);
    }
    ref = input.ref.trim() || null;
  }
  const pending = await db.workItemMerge.findMany({ where: { repoKey, releasedAt: null }, select: { workItemId: true, mergedAt: true } });
  if (pending.length === 0) throw new ActionError("Repo này không còn việc nào chờ phát hành — tải lại trang");
  const cutoff = manualCutoff(pending, upTo as string | null, new Date());
  if (!cutoff) throw new ActionError("Việc đã chọn không còn chờ phát hành — tải lại trang");
  const outcome = await releaseRepo({ repoKey, ref, releasedAt: cutoff, source: "manual", createdById: session.user.id });
  revalidatePath(RELEASES_PATH);
  return { merges: outcome.merges, done: outcome.done, waiting: outcome.waiting };
}
