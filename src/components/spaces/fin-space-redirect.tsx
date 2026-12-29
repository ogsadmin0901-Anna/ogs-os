"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { finSpaceRedirect } from "@/lib/spaces/space-frame-model";

/**
 * OGS-381: space FIN — trang danh sách / khách hàng cũ không còn (link cũ chuyển sang Khách hàng Studio hoặc Báo cáo & Tài chính › Công
 * việc). Layout space đã chuyển hướng khi mở thẳng link; layout không render lại khi chuyển trang trong app (vd từ chi tiết việc bấm sang
 * /spaces/<FIN>/customers/<id>) → chặn thêm ở trình duyệt: không hiện trang cũ, thay URL bằng đích mới (không để lại trang cũ trong lịch sử).
 */
export function FinSpaceRedirect({
  spaceId,
  clientsSpaceId,
  children,
}: {
  spaceId: string;
  clientsSpaceId: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const target = finSpaceRedirect(pathname, spaceId, clientsSpaceId);
  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);
  return target ? null : <>{children}</>;
}
