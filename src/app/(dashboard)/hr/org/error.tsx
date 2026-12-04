"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

// Sơ đồ tổ chức (OGS-21) — trạng thái lỗi khi tải dữ liệu.
export default function HrOrgError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[hr/org] lỗi tải sơ đồ tổ chức:", error);
  }, [error]);
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200/70 bg-white px-4 py-14 text-center" role="alert">
      <p className="text-[14px] font-medium text-slate-800">Không tải được sơ đồ tổ chức</p>
      <p className="text-[13px] text-slate-500">Vui lòng thử lại. Nếu vẫn lỗi, báo quản trị viên.</p>
      <Button variant="outline" size="sm" onClick={() => reset()}>
        Thử lại
      </Button>
    </div>
  );
}
