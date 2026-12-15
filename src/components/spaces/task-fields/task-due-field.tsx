"use client";

import { updateWorkItem } from "@/actions/work-items";
import { toastActionError } from "@/lib/toast-helpers";
import type { Ymd } from "@/lib/calendar-time";
import { DeadlineInput } from "@/components/spaces/task-fields/deadline-input";

/**
 * Ô Hạn (ngày + giờ — OGS-152) của 1 work item ở màn không có panel việc (Lịch, Việc của tôi): lưu qua updateWorkItem (server kiểm
 * quyền sửa việc), lỗi → toast + ô trả về giá trị cũ; lưu xong → `onSaved` để màn tải lại danh sách / lịch.
 */
export function TaskDueField({ workItemId, deadline, deadlineTime, disabled = false, onSaved, className, inputClassName = "h-9 text-[13px]" }: {
  workItemId: string;
  deadline: Ymd | null;
  deadlineTime: string | null;
  disabled?: boolean;
  onSaved?: () => void;
  className?: string;
  /** Cỡ ô (điện thoại: cao hơn cho dễ chạm). */
  inputClassName?: string;
}) {
  return (
    <DeadlineInput
      className={className}
      inputClassName={inputClassName}
      disabled={disabled}
      value={{ date: deadline ?? "", time: deadline ? (deadlineTime ?? "") : "" }}
      onSave={async (patch) => {
        try {
          await updateWorkItem(workItemId, { ...patch });
          onSaved?.();
          return true;
        } catch (err) {
          toastActionError(err);
          return false;
        }
      }}
    />
  );
}
