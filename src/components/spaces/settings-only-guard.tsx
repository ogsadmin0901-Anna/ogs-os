"use client";

import { usePathname } from "next/navigation";
import { isSpaceSettingsPath } from "@/lib/app-shell/app-nav-model";
import { SpaceUnavailable } from "@/components/spaces/space-unavailable";

/**
 * OGS-238 (review): CEO / Admin không là thành viên mở Cài đặt space từ Hệ thống › Không gian — layout `[spaceId]` chỉ bỏ chặn thành viên
 * vì đang ở /settings. Layout không render lại khi chuyển trang trong app, nên rời /settings sang trang việc (/board, /backlog…) bằng link
 * nội bộ thì ở đây tự hiện màn "không mở được" như khi mở thẳng link. Dữ liệu việc vẫn do page / action tự chặn.
 */
export function SettingsOnlyGuard({ spaceId, children }: { spaceId: string; children: React.ReactNode }) {
  const pathname = usePathname();
  if (!isSpaceSettingsPath(pathname)) return <SpaceUnavailable spaceId={spaceId} />;
  return <>{children}</>;
}
