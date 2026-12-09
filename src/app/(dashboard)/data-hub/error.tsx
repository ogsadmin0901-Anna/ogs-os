"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ScreenError } from "@/components/screen-state";

// Data Hub — lỗi + Thử lại (OGS-83). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ tab).
export default function DataHubError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    console.error("[data-hub] route error:", error);
  }, [error]);
  return (
    <ScreenError
      message="Không tải được dữ liệu Data Hub. Bấm Thử lại — nếu vẫn lỗi, hãy báo quản trị viên."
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
