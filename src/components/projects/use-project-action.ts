"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";

export interface ActionMessages {
  ok?: string;
  fail: string;
}

/**
 * Thẻ tự tải dữ liệu bằng server action (vd thẻ trong chat): bọc trong Provider này để mọi
 * nút dùng useProjectAction bên trong tải lại thẻ sau khi lưu (router.refresh() không tải lại dữ liệu thẻ tự tải).
 */
export const ActionRefreshContext = createContext<(() => void) | null>(null);

/**
 * Gọi 1 server action của tab Dự án: khoá nút khi đang lưu, báo thành công / lỗi (toast) rồi tải lại dữ liệu trang.
 * Trả true khi lưu được (để hộp thoại tự đóng).
 */
export function useProjectAction(): { busy: boolean; run: (fn: () => Promise<unknown>, messages: ActionMessages) => Promise<boolean> } {
  const router = useRouter();
  const reload = useContext(ActionRefreshContext);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn: () => Promise<unknown>, messages: ActionMessages): Promise<boolean> => {
      setBusy(true);
      try {
        await fn();
        if (messages.ok) toast.success(messages.ok);
        router.refresh();
        reload?.();
        return true;
      } catch (err) {
        toast.error(actionErrorMessage(err, messages.fail));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [router, reload],
  );
  return { busy, run };
}
