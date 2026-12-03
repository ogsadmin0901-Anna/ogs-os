"use server";

// Server actions phiên trao đổi với Claude (giao diện Discovery: khung "Đề xuất từ trao đổi với Claude" + hộp duyệt).
// Spec: docs/superpowers/specs/2026-11-23-voice-discussion-discovery-design.md. Lõi dùng chung với connector MCP: src/lib/discussion/core.ts.
// Quyền: xem = đọc được space đích ("space.view"); quyết / sửa / ẩn = "issue.create" của space đích (như nút Add); bot không ghi.
// Lỗi = ActionError (docs/ERRORS.md).

import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { decideStories, getDiscussionDetail, hideSession, listSpaceDiscussions, updateStory } from "@/lib/discussion/core";
import type { DecideResult, DiscussionDetail, DiscussionPriority, DiscussionSessionSummary } from "@/lib/discussion/types";

function asObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ActionError("Dữ liệu không hợp lệ");
  return input as Record<string, unknown>;
}

/** Phiên còn US chờ của space (≤ 30 ngày, chưa ẩn), mới nhất trước; `projectId` = chỉ phiên của dự án đó (trang dự án). */
export async function listDiscussions(input: { spaceId: string; projectId?: string | null }): Promise<DiscussionSessionSummary[]> {
  const session = await requireAuth();
  const data = asObject(input);
  return listSpaceDiscussions(session, { spaceId: data.spaceId, projectId: data.projectId });
}

/** Chi tiết 1 phiên cho hộp duyệt (mọi US kể cả đã quyết; canDecide = được đưa vào / bỏ / sửa). */
export async function getDiscussion(id: string): Promise<DiscussionDetail> {
  const session = await requireAuth();
  return (await getDiscussionDetail(session, id)).detail;
}

/** Sửa tại chỗ 1 US còn chờ duyệt: chỉ trường gửi lên (cùng giới hạn độ dài như lúc tạo). */
export async function updateDiscussionStory(input: {
  id: string;
  title?: string;
  story?: string;
  acceptance?: string[];
  priority?: DiscussionPriority;
}): Promise<void> {
  const session = await requireAuth();
  const data = asObject(input);
  await updateStory(session, { id: data.id, title: data.title, story: data.story, acceptance: data.acceptance, priority: data.priority });
}

/** Đưa vào Discovery (`add`) / bỏ (`drop`) theo id US. US đã quyết / không thuộc phiên → `skipped` (không huỷ cả lệnh). */
export async function decideDiscussionStories(input: { sessionId: string; add: string[]; drop: string[] }): Promise<DecideResult> {
  const session = await requireAuth();
  const data = asObject(input);
  if (typeof data.sessionId !== "string") throw new ActionError("Phiên trao đổi không hợp lệ");
  return decideStories(session, data.sessionId, { add: data.add, drop: data.drop });
}

/** Ẩn phiên khỏi khung đề xuất (US giữ nguyên; link phiên vẫn mở được). */
export async function hideDiscussion(id: string): Promise<void> {
  const session = await requireAuth();
  await hideSession(session, id);
}
