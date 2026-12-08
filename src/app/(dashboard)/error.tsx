"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ScreenError } from "@/components/screen-state";

// Lỗi khi tải 1 trang (chưa có số liệu nào) — trạng thái "Lỗi" dùng chung (OGS-63): báo lỗi + Thử lại (tải lại dữ liệu từ máy chủ).
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  useEffect(() => {
    console.error("[dashboard] route error:", error);
  }, [error]);

  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <ScreenError
        className="w-full max-w-xl"
        title="Đã có lỗi xảy ra"
        message="Trang này gặp sự cố khi tải dữ liệu. Kiểm tra mạng rồi bấm Thử lại — nếu vẫn lỗi, hãy báo cho quản trị viên."
        onRetry={retry}
      />
    </div>
  );
}
