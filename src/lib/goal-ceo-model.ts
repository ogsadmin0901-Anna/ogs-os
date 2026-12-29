import { v63HasRole, type V63RoleInput } from "@/lib/rbac/v63-model";

// OGS-267 (Anna 25/12: "remove ngay") — luật THUẦN "được xem Goals": dữ liệu mục tiêu công ty (goal, KR, file, bình luận, goal trên Lộ trình /
// Timeline / ô chọn goal của epic) CHỈ CEO. Theo mẫu khoá "chỉ CEO" của OGS-257 (data-hub-ceo-model.ts). Test: goal-ceo-model.test.ts.
// Phần đọc DB ở goal-access.ts (canViewGoalsUser / requireGoalViewer) — MỌI chỗ kiểm xem Goals đi qua đó, không kiểm goals.view trực tiếp.
//  - Được xem = có quyền goals.view (Admin có qua bypass) VÀ là CEO.
//  - CEO = vai V6.3 "ceo" (cột User.v63_role) HOẶC còn vai cũ "CEO" (role key "ceo") — giữ vai cũ để CEO chưa chuyển sang V6.3 không mất
//    Goals (PO chốt Q1 = A). Admin không có vai CEO, vai gộp (finppl, salesops), vai cũ Sale / Operation / QA / Dev: bị chặn.
//  - Bot / tài khoản hệ thống (enum SYSTEM) / tài khoản có token agent: luôn chặn. MCP (Claude) chạy dưới tài khoản người dùng nên theo đúng
//    tài khoản đó: CEO đọc được, người khác bị chặn (PO chốt Q2 = A).

/** Key role của vai CEO cũ (bảng role). */
export const LEGACY_CEO_ROLE_KEY = "ceo";

export interface GoalsViewerCandidate {
  /** Có quyền goals.view (đã gộp role cũ + role V6.3 + quyền riêng; Admin qua bypass). */
  hasGoalsView: boolean;
  /** Tài khoản hệ thống (enum SYSTEM). */
  isSystem: boolean;
  /** Tài khoản có token agent (bot AI). */
  hasAgentToken: boolean;
  /** Cột User.v63_role. */
  /** OGS-329: 1 mã hoặc danh sách mọi vai đang giữ (UserGrants.v63Roles). */
  v63Role: V63RoleInput;
  /** Key các role được gán (role cũ + role v63_*). */
  roleKeys: readonly string[];
}

/** Có tính là CEO cho Goals không (vai V6.3 CEO hoặc vai CEO cũ; bot / tài khoản hệ thống không bao giờ). */
export function isGoalsCeo(who: Omit<GoalsViewerCandidate, "hasGoalsView">): boolean {
  if (who.isSystem || who.hasAgentToken) return false;
  return v63HasRole(who.v63Role, "ceo") || who.roleKeys.includes(LEGACY_CEO_ROLE_KEY);
}

/** CHỖ KIỂM CHUNG "được xem Goals": goals.view + là CEO. */
export function canViewGoals(who: GoalsViewerCandidate): boolean {
  return who.hasGoalsView && isGoalsCeo(who);
}

/** Câu báo khi không được xem / dùng Goals (action, MCP). API trả 403. */
export const GOALS_DENIED = "Chỉ CEO được xem và dùng Goals";

/** Đường dẫn chỉ người được xem Goals mở được (luật chặn theo đường dẫn ở v63-nav-model.ts áp cho MỌI người, kể cả Admin, người dùng cũ). */
export const GOALS_CEO_ONLY_PREFIXES = ["/goals"] as const;

/** Khoá quyền của module Goals (bỏ khỏi danh sách quyền gửi xuống giao diện / GET /me khi không được xem Goals). */
export function isGoalPermissionKey(key: string): boolean {
  return key.startsWith("goals.");
}
