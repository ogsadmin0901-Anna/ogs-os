import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isProposableTypeName } from "@/lib/intake";
import { createFeedback } from "@/actions/feedback";
import { proposeWorkItem } from "@/actions/work-item-intake";
import { discoveryDescription, discoveryItemPath, feedbackLabel } from "@/lib/discussion/model";
import type { DiscoveryTarget } from "@/lib/discussion/target";
import type { DiscoveryKind, DiscussionStoryInput } from "@/lib/discussion/types";

// Đưa 1 US của phiên vào Discovery — 1 hàm dùng chung cho MCP (decide_stories) + giao diện (decideDiscussionStories). Gọi ĐÚNG server
// action của nút Add (người gọi = người đang dùng, requireAuth đọc lại mỗi lần): bảng Feedback → createFeedback (loại US, sản phẩm / dự án
// của phiên theo luật createFeedback); space Scrum → proposeWorkItem (intake PROPOSED loại Story, sản phẩm của phiên, dự án → ô Dự án
// discoveryProjectId — quyết định 2). Quyền tạo mục ("issue.create") do 2 action đó kiểm; ở đây không thêm luật quyền.

export interface AddedDiscoveryItem {
  kind: DiscoveryKind;
  /** Id Idea (feedback) / WorkItem (work_item). */
  ref: string;
  /** Mã đọc được: "EXC-123" / Feedback "…". */
  label: string;
  /** Đường dẫn trong OS. */
  path: string;
}

/** Loại mục Discovery của space: "Story" / "User Story" nếu có, không thì loại đề xuất được đầu tiên (như Agent PO tạo Discovery). */
async function storyTypeId(spaceId: string): Promise<string> {
  const types = await db.workItemType.findMany({ where: { spaceId }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const proposable = types.filter((t) => isProposableTypeName(t.name));
  const hit = proposable.find((t) => /^(user )?story$/i.test(t.name.trim())) ?? proposable[0];
  if (!hit) throw new ActionError("Space không có loại việc nào đưa vào Discovery được (Story / Task)");
  return hit.id;
}

export async function addStoryToDiscovery(target: DiscoveryTarget, story: Pick<DiscussionStoryInput, "title" | "story" | "acceptance">, source: string): Promise<AddedDiscoveryItem> {
  const description = discoveryDescription(story, source);
  if (target.kind === "feedback") {
    const { id } = await createFeedback({
      title: story.title,
      description,
      feedbackType: "US",
      spaceId: target.spaceId,
      productId: target.productId,
      projectId: target.projectId,
    });
    return { kind: "feedback", ref: id, label: feedbackLabel(story.title), path: discoveryItemPath("feedback", target.spaceId, id) };
  }
  const created = await proposeWorkItem({
    spaceId: target.spaceId,
    title: story.title,
    typeId: await storyTypeId(target.spaceId),
    parentId: null,
    productId: target.productId,
    description,
    discoveryProjectId: target.projectId,
  });
  return { kind: "work_item", ref: created.id, label: created.key ?? story.title, path: discoveryItemPath("work_item", target.spaceId, created.id) };
}
