import { notFound } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { findFeedbackBoardSpace } from "@/lib/feedback-space";
import { loadFeedbackBoardData } from "@/lib/feedback-board-data";
import { FeedbackBoard } from "@/components/feedback/feedback-board";
import { DiscussionProposals } from "@/components/discussion/discussion-proposals";

export default async function SpaceFeedbackPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<{ selected?: string }>;
}) {
  const [{ spaceId }, { selected }] = await Promise.all([params, searchParams]);
  // Session đã kiểm (role đọc lại từ DB, user bị khoá bị chặn) — không dùng auth() thô.
  const session = await requireAuth();

  // Bảng Feedback (tab Discovery) chỉ có ở space phát triển và DISCOVERY_BOARD_SPACE_KEYS (vd Execution); dữ liệu riêng từng space.
  // Kiểm thành viên TRƯỚC mọi lần đọc dữ liệu (layout render song song với page).
  const space = await findFeedbackBoardSpace(spaceId);
  if (!space || !(await canAccessSpace(session, space.id))) notFound();

  const data = await loadFeedbackBoardData(session, space);
  return (
    <div className="space-y-4">
      {/* Phiên trao đổi với Claude còn US chờ duyệt (?discussion=<id> mở sẵn hộp duyệt). */}
      <DiscussionProposals spaceId={space.id} />
      <FeedbackBoard {...data} initialSelectedId={typeof selected === "string" ? selected : null} />
    </div>
  );
}
