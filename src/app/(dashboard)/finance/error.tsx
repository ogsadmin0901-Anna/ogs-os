"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ScreenError } from "@/components/screen-state";

// Finance — lỗi + Thử lại (OGS-69). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ tab).
export default function FinanceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    console.error("[finance] route error:", error);
  }, [error]);
  return (
    <ScreenError
      message="Có lỗi khi đọc dữ liệu Finance. Bấm Thử lại — nếu vẫn lỗi, hãy báo quản trị viên."
      retrying={pending}
      onRetry={() =>
        startTransition(() => {
          router.refresh();
          reset();
        })
      }
    />
  );
}
