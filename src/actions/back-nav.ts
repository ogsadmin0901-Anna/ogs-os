"use server";

import { requireAuth } from "@/lib/require-auth";
import { hasAnyPermission, routeGateAllows } from "@/lib/rbac/forbidden";
import { CEO_LEGACY_PERMISSIONS, CEO_LIST_PATH, CEO_PATH } from "@/lib/ceo/ceo-overview-model";
import { canUseCeoRadarUser } from "@/lib/ceo/ceo-access-server";
import { HOME_PATH, sanitizeBackCandidates } from "@/lib/back-nav-model";

// Nút "← Quay lại" (OGS-241, spec mục 8): mở thẳng link (trong phiên chưa có trang trước) → về trang cha theo breadcrumb; người xem không
// vào được trang cha → trang cấp trên gần nhất được vào; không có trang nào → Trang chủ. Danh sách trang cha do trình duyệt tính
// (backFallbacks — src/lib/back-nav-model.ts), máy chủ chỉ chọn — lọc lại đường dẫn vì server action là endpoint công khai.

/**
 * Trang tự kiểm quyền với MỌI người (luật đường dẫn chỉ chặn vai V6.3): trang con của /ceo ngoài 7 tab (/ceo/process-templates…) — quyền cũ;
 * Báo cáo & Tài chính (/finance — OGS-381: Staff mở việc FIN từ link, Quay lại không rơi vào trang 403) — finance.view / finance.manage.
 */
const PAGE_PERMISSIONS = [
  [CEO_PATH, CEO_LEGACY_PERMISSIONS],
  ["/finance", ["finance.view", "finance.manage"]],
] as const;

const pathOnly = (path: string) => path.split(/[?#]/, 1)[0];

function startsWith(path: string, base: string): boolean {
  const p = pathOnly(path);
  return p === base || p.startsWith(`${base}/`);
}

/** CEO Command Center (/ceo — 7 tab, và /ceo/list chuyển về đó): OGS-337 chỉ CEO V6.3 có khoá ceo.radar. */
const isCeoCenter = (path: string) => pathOnly(path) === CEO_PATH || pathOnly(path) === CEO_LIST_PATH;

export async function pickBackTarget(candidates: unknown): Promise<string> {
  const session = await requireAuth().catch(() => null);
  if (!session) return HOME_PATH;
  const userId = session.user.id;
  for (const path of sanitizeBackCandidates(candidates)) {
    if (path === HOME_PATH) return HOME_PATH;
    if (!(await routeGateAllows(userId, path))) continue;
    if (isCeoCenter(path)) {
      if (!(await canUseCeoRadarUser(userId))) continue;
      return path;
    }
    const page = PAGE_PERMISSIONS.find(([base]) => startsWith(path, base));
    if (page && !(await hasAnyPermission(userId, page[1]))) continue;
    return path;
  }
  return HOME_PATH;
}
