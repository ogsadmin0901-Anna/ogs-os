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

// Cấp cha breadcrumb đang hiện mà không suy ra được từ URL (?from=<khách> → Khách › Dự án — máy chủ đã kiểm quyền từng cấp). Breadcrumb
// ghi theo URL đang mở; nút Quay lại ưu tiên các cấp này khi mở thẳng link (OGS-241 — "về trang cha theo breadcrumb").
let contextParents: { url: string; hrefs: readonly string[] } | null = null;

export function setContextParents(url: string, hrefs: readonly string[]): void {
  contextParents = hrefs.length > 0 ? { url, hrefs } : null;
}

export function getContextParents(url: string): readonly string[] {
  return contextParents?.url === url ? contextParents.hrefs : [];
}
