"use server";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/rbac/require";
import { readableSpaceWhere, readableWorkItemWhere, type AuthzSession } from "@/lib/authz";

interface ActivityItem {
  id: string;
  type: string;
  title: string;
  description: string;
  link: string | null;
  userName: string;
  createdAt: Date;
}

const ACTIVITY_LIMIT_MAX = 200;

// Phạm vi đọc (docs/AUTHZ.md): chỉ hoạt động thuộc space người xem đọc được — không phải thành viên thì không thấy gì.
// Dữ liệu không thuộc space nào → chỉ ADMIN. Bug gắn work item có security level → chỉ thành viên level đó (kể cả ADMIN).

/** Bug người xem đọc được: thuộc space đọc được VÀ (không gắn work item, hoặc work item đó xem được). */
function readableBugWhere(session: AuthzSession): Prisma.BugWhereInput {
  return {
    AND: [readableSpaceWhere(session), { OR: [{ workItemId: null }, { workItem: { is: readableWorkItemWhere(session) } }] }],
  };
}

/** Bình luận trên bug / test case / work item đọc được (bình luận goal, CRM… không thuộc Activity). */
function readableCommentWhere(session: AuthzSession): Prisma.CommentWhereInput {
  return {
    OR: [
      { bugId: { not: null }, bug: { is: readableBugWhere(session) } },
      { testCaseId: { not: null }, testCase: { is: readableSpaceWhere(session) } },
      { workItemId: { not: null }, workItem: { is: readableWorkItemWhere(session) } },
    ],
  };
}

function commentActivity(c: {
  id: string;
  createdAt: Date;
  author: { name: string };
  bug: { id: string; title: string } | null;
  testCase: { id: string; title: string } | null;
  workItem: { id: string; title: string; spaceId: string | null } | null;
}): ActivityItem {
  const base = { id: `comment-${c.id}`, type: "comment", userName: c.author.name, createdAt: c.createdAt };
  if (c.bug) return { ...base, title: "Commented on bug", description: c.bug.title, link: `/bugs/${c.bug.id}` };
  if (c.testCase) return { ...base, title: "Commented on test case", description: c.testCase.title, link: `/test-cases/${c.testCase.id}` };
  const item = c.workItem;
  const link = item?.spaceId ? `/spaces/${item.spaceId}/work-items/${item.id}` : null;
  return { ...base, title: "Commented on work item", description: item?.title ?? "", link };
}

/**
 * Hoạt động gần đây — cần RBAC "activity.view" (trang Activity cũng kiểm, guard đi cùng dữ liệu) và chỉ gồm
 * hoạt động trong các space người xem đọc được.
 */
export async function getRecentActivity(limit = 30): Promise<ActivityItem[]> {
  const session = await requirePermission("activity.view");
  limit = Number.isInteger(limit) ? Math.min(ACTIVITY_LIMIT_MAX, Math.max(1, limit)) : 30;
  const bugWhere = readableBugWhere(session);
  const [bugs, comments, bugHistory, testRounds] = await Promise.all([
    db.bug.findMany({
      where: bugWhere,
      select: { id: true, title: true, createdAt: true, reporter: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    db.comment.findMany({
      where: readableCommentWhere(session),
      // select thay include → KHÔNG kéo cột content (Text) cho mỗi dòng.
      select: {
        id: true,
        createdAt: true,
        author: { select: { name: true } },
        bug: { select: { id: true, title: true } },
        testCase: { select: { id: true, title: true } },
        workItem: { select: { id: true, title: true, spaceId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    db.bugHistory.findMany({
      where: { bug: bugWhere },
      include: {
        bug: { select: { id: true, title: true } },
        changedBy: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    db.testRound.findMany({
      where: { testCase: readableSpaceWhere(session) },
      include: {
        testCase: { select: { id: true, title: true } },
        tester: { select: { name: true } },
      },
      orderBy: { testedAt: "desc" },
      take: limit,
    }),
  ]);

  const activities: ActivityItem[] = [
    ...bugs.map((b) => ({
      id: `bug-${b.id}`,
      type: "bug_created",
      title: "New bug reported",
      description: b.title,
      link: `/bugs/${b.id}`,
      userName: b.reporter.name,
      createdAt: b.createdAt,
    })),
    ...comments.map(commentActivity),
    ...bugHistory.map((h) => ({
      id: `history-${h.id}`,
      type: "status_change",
      title: `Bug ${h.fromStatus} → ${h.toStatus}`,
      description: h.bug.title,
      link: `/bugs/${h.bug.id}`,
      userName: h.changedBy.name,
      createdAt: h.createdAt,
    })),
    ...testRounds.map((r) => ({
      id: `round-${r.id}`,
      type: "test_round",
      title: `Test Round ${r.roundNumber}: ${r.result}`,
      description: r.testCase.title,
      link: `/test-cases/${r.testCase.id}`,
      userName: r.tester.name,
      createdAt: r.testedAt,
    })),
  ];

  return activities.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, limit);
}
