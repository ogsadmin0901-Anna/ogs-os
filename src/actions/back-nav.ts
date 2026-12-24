"use server";

import { requireAuth } from "@/lib/require-auth";
import { hasAnyPermission, routeGateAllows } from "@/lib/rbac/forbidden";
import { CEO_PAGE_PERMISSIONS, CEO_PATH } from "@/lib/ceo/ceo-overview-model";
import { HOME_PATH, sanitizeBackCandidates } from "@/lib/back-nav-model";

// Nút "← Quay lại" (OGS-241, spec mục 8): mở thẳng link (trong phiên chưa có trang trước) → về trang cha theo breadcrumb; người xem không
// vào được trang cha → trang cấp trên gần nhất được vào; không có trang nào → Trang chủ. Danh sách trang cha do trình duyệt tính
// (backFallbacks — src/lib/back-nav-model.ts), máy chủ chỉ chọn — lọc lại đường dẫn vì server action là endpoint công khai.

/** Trang tự kiểm quyền với MỌI người (luật đường dẫn chỉ chặn người có vai V6.3). */
const PAGE_PERMISSIONS = [[CEO_PATH, CEO_PAGE_PERMISSIONS]] as const;

function startsWith(path: string, base: string): boolean {
  const p = path.split(/[?#]/, 1)[0];
  return p === base || p.startsWith(`${base}/`);
}

export async function pickBackTarget(candidates: unknown): Promise<string> {
  const session = await requireAuth().catch(() => null);
  if (!session) return HOME_PATH;
  const userId = session.user.id;
  for (const path of sanitizeBackCandidates(candidates)) {
    if (path === HOME_PATH) return HOME_PATH;
    if (!(await routeGateAllows(userId, path))) continue;
    const page = PAGE_PERMISSIONS.find(([base]) => startsWith(path, base));
    if (page && !(await hasAnyPermission(userId, page[1]))) continue;
    return path;
  }
  return HOME_PATH;
}
