import "server-only";

import {
  getFeedbackEpics,
  getFeedbackFieldSettings,
  getFeedbackProjectTargets,
  getFeedbackProjects,
  getFeedbacks,
  getFeedbackSprints,
  getFeedbackThemes,
} from "@/actions/feedback";
import type { AuthzSession } from "@/lib/authz";
import { db } from "@/lib/db";
import { FEEDBACK_SPACE_KEY, getFeedbackPermissions, type FeedbackSpace } from "@/lib/feedback-space";
import { feedbackAsksProduct } from "@/lib/feedback-product";
import { humanUserWhere } from "@/lib/system-users";

// Dữ liệu cho FeedbackBoard — dùng chung giữa bảng Feedback của space (/spaces/<id>/feedback) và tab Discovery của trang dự án
// (EXC-1563, chỉ feedback gắn dự án). Người gọi đã kiểm người xem đọc được space (mọi action bên dưới cũng tự kiểm lại).

export async function loadFeedbackBoardData(session: AuthzSession, space: FeedbackSpace, projectId?: string) {
  const [feedbacks, permissions, members, products, fieldSettings, epics, sprints, themes, projects, projectTargets] = await Promise.all([
    getFeedbacks(space.id, projectId),
    getFeedbackPermissions(session, space.id),
    // Người làm chỉ chọn trong thành viên space (server cũng kiểm) — khoá xếp cuối và có nhãn (locked). Không gồm tài khoản hệ thống.
    db.spaceMember.findMany({
      where: { spaceId: space.id, user: humanUserWhere() },
      select: { user: { select: { id: true, name: true, locked: true, avatarUrl: true } } },
    }),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getFeedbackFieldSettings(space.id),
    getFeedbackEpics(space.id),
    getFeedbackSprints(space.id),
    getFeedbackThemes(space.id),
    getFeedbackProjects(space.id),
    // Cột / Group by "Chỉ tiêu" chỉ ở tab Discovery của dự án (EXC-2088) → bảng chung không cần.
    projectId ? getFeedbackProjectTargets(space.id, projectId) : Promise.resolve([]),
  ]);
  const users = members
    .map((m) => m.user)
    .sort((a, b) => Number(a.locked) - Number(b.locked) || (a.name ?? "").localeCompare(b.name ?? "", "vi"));
  return {
    feedbacks,
    space,
    users,
    products,
    askProduct: feedbackAsksProduct(space.key, FEEDBACK_SPACE_KEY),
    fieldSettings,
    permissions,
    epics,
    sprints,
    themes,
    projects,
    projectTargets,
    me: { id: session.user.id, isAdmin: session.user.role === "ADMIN" },
  };
}

export type FeedbackBoardData = Awaited<ReturnType<typeof loadFeedbackBoardData>>;
