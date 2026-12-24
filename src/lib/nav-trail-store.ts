// Đường đi của người dùng trong phiên (OGS-63) — 1 bản duy nhất trong bộ nhớ trang (không lưu xuống máy). Breadcrumb ghi
// (src/components/breadcrumb.tsx — mỗi lần đổi URL, xoá khi đăng xuất); nút Quay lại dùng chung (src/components/back-button.tsx — OGS-241)
// đọc lúc bấm.

import { EMPTY_TRAIL, type NavTrail } from "@/lib/nav-trail-model";

let trail: NavTrail = EMPTY_TRAIL;

export function getNavTrail(): NavTrail {
  return trail;
}

export function setNavTrail(next: NavTrail): void {
  trail = next;
}
