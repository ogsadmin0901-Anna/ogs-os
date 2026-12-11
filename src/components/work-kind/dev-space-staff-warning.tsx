"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { needsStaffInDevSpaceWarning } from "@/lib/work-kind/work-kind-model";

// OGS-118: tạo việc trong space phát triển (OGS AI OS — chỉ việc xây OS) mà người làm là nhân viên → cảnh báo vàng + nút "Chọn dự án
// khách" (mở space "Dự án khách hàng"; chưa có space này → chỉ hiện chữ). Chỉ cảnh báo — người tạo vẫn tạo tiếp được, server không chặn.

/** Dữ liệu server gửi xuống (src/lib/work-kind/work-kind-server.ts getDevSpaceCreateGuard) — null = không phải space phát triển. */
export interface DevSpaceGuardData {
  agentIds: string[];
  adminIds: string[];
  customerProjectsHref: string | null;
}

export function DevSpaceStaffWarning({
  guard,
  assigneeId,
  className,
}: {
  guard: DevSpaceGuardData | null | undefined;
  assigneeId: string | null | undefined;
  className?: string;
}) {
  const t = useTranslations("components.workKind");
  const agentIds = useMemo(() => new Set(guard?.agentIds ?? []), [guard]);
  const adminIds = useMemo(() => new Set(guard?.adminIds ?? []), [guard]);
  if (!guard || !needsStaffInDevSpaceWarning({ isDevSpace: true, assigneeId, agentIds, adminIds })) return null;
  return (
    <div
      role="status"
      data-dev-space-warning
      className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800", className)}
    >
      <AlertTriangle size={14} aria-hidden className="shrink-0 text-amber-600" />
      <span className="min-w-0 flex-1">{t("canhBaoSpacePhatTrien")}</span>
      {guard.customerProjectsHref && (
        <Link
          href={guard.customerProjectsHref}
          className="shrink-0 rounded-md border border-amber-300 bg-white px-2 py-0.5 font-semibold text-amber-800 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50"
        >
          {t("chonDuAnKhach")}
        </Link>
      )}
    </div>
  );
}
