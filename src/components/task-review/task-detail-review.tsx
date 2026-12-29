"use client";

import { isWorkStatus } from "@/lib/work-item-status";
import type { CalendarTaskRef } from "@/lib/time-block-types";
import type { TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { TaskReviewHead } from "./task-review-head";

// OGS-382: khối duyệt (Duyệt / Trả sửa — TaskReviewHead, cùng luật quyền canDecideApproval + decideTaskReview với Hộp xử lý) trong các
// khung chi tiết việc dùng chung chi tiết của Calendar: drawer "Việc của tôi" / Lịch / CEO Command Center, màn chi tiết điện thoại và
// popup việc trên Lịch của Không gian. Chỉ work item (subtask không theo luồng duyệt); bỏ việc Deal như chi tiết việc trong Không gian.
// Máy chủ tự trả rỗng khi việc không chờ duyệt / việc của Agent → khối ẩn; người không được quyết thì không thấy 2 nút.

export function TaskDetailReview({ task, status, typeName, onDecided }: {
  task: CalendarTaskRef;
  /** Trạng thái hiện tại — đổi thì khối hỏi lại máy chủ. */
  status: string;
  typeName?: string | null;
  /** Đã Duyệt / Trả sửa → trạng thái mới (khung tải lại chi tiết + báo danh sách / lưới). */
  onDecided: (change: TaskStatusChange) => void;
}) {
  if (task.kind !== "item" || typeName === "Deal") return null;
  return (
    <TaskReviewHead key={`review:${task.id}`} workItemId={task.id} refreshKey={status}
      onDecided={(next) => { if (isWorkStatus(next)) onDecided({ task, status: next }); }} />
  );
}
