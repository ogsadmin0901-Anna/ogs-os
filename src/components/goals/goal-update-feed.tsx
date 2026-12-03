"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { deleteGoalUpdate } from "@/actions/goal-updates";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { GoalUpdateEntry } from "@/components/goals/goal-update-entry";
import type { GoalUpdateItem } from "@/lib/goal-types";
import { canModifyGoalUpdate } from "@/lib/goal-rules";
import { actionErrorMessage } from "@/lib/action-error";

// Lịch sử update (mới nhất trước) + xác nhận xoá. Xoá update MỚI NHẤT → goal/KR quay về trạng thái trước update đó.
// Sửa / xoá (goal-rules.ts canModifyGoalUpdate): update của người khác = `goals.edit`; update của mình khi VẪN còn quyền
// đăng (server kiểm lại cùng luật).

export interface GoalUpdateFeedProps {
  /** Mới nhất trước. */
  updates: GoalUpdateItem[];
  currentUserId: string;
  /** `goals.edit` (sửa goal của người khác; ADMIN luôn có) → sửa/xoá mọi update. */
  canEditOthers: boolean;
  /** User còn quyền đăng update cho goal/KR này → được sửa/xoá update CỦA MÌNH. */
  canPost: boolean;
  /** "goal" | "KR" — dùng trong câu giải thích khi xoá. */
  noun: string;
  onEdited: (id: string, body: string) => void;
  onDeleted: (id: string) => void;
}

function deleteHint(isLatest: boolean, noun: string): string {
  return isLatest
    ? `Đây là cập nhật mới nhất: xoá xong, ${noun} quay về trạng thái, điểm và ngày mục tiêu như trước khi đăng cập nhật này.`
    : `Cập nhật sẽ bị xoá khỏi lịch sử. Trạng thái hiện tại của ${noun} không đổi.`;
}

export function GoalUpdateFeed({ updates, currentUserId, canEditOthers, canPost, noun, onEdited, onDeleted }: GoalUpdateFeedProps) {
  const [pending, setPending] = useState<GoalUpdateItem | null>(null);
  const deleting = useRef(false);

  async function confirmDelete() {
    const target = pending;
    if (!target || deleting.current) return;
    deleting.current = true;
    setPending(null);
    try {
      await deleteGoalUpdate(target.id);
      toast.success("Đã xoá cập nhật");
      onDeleted(target.id);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được cập nhật"));
    } finally {
      deleting.current = false;
    }
  }

  return (
    <>
      <ol aria-label="Lịch sử cập nhật" className="divide-y divide-slate-100">
        {updates.map((u) => (
          <GoalUpdateEntry
            key={u.id}
            update={u}
            canModify={canModifyGoalUpdate({ editOthers: canEditOthers }, canPost, u.author.id === currentUserId)}
            onEdited={onEdited}
            onRequestDelete={setPending}
          />
        ))}
      </ol>
      <ConfirmDialog
        open={pending != null}
        title="Xoá cập nhật này?"
        description={deleteHint(pending != null && updates[0]?.id === pending.id, noun)}
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={confirmDelete}
        onCancel={() => setPending(null)}
      />
    </>
  );
}
