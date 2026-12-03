"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateGoal } from "@/actions/goals";
import { actionErrorMessage } from "@/lib/action-error";

/** Lưu 1 phần field của goal (sửa inline) → toast lỗi rõ ràng + refresh dữ liệu server. */
export function useGoalSave(goalId: string) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  const save = useCallback(
    async (patch: Record<string, unknown>, okMessage?: string): Promise<boolean> => {
      setSaving(true);
      try {
        await updateGoal(goalId, patch);
        if (okMessage) toast.success(okMessage);
        router.refresh();
        return true;
      } catch (err) {
        toast.error(actionErrorMessage(err, "Không lưu được thay đổi"));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [goalId, router],
  );

  return { save, saving };
}
