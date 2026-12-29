// OGS-374 — quyền của CEO V6.3 trên Task / Project ở MỌI space (Anna chốt 28/12, OGS-366 Q2 / Q14). Luật THUẦN (test ceo-power-model.test.ts).
//
// CEO = người có vai CEO V6.3 (role v63_ceo / vai gộp có "ceo" — CEO_ROLE_KEYS), người thật. Admin hệ thống KHÔNG tự thành CEO. Agent / bot /
// MCP / token (kể cả của CEO) không có quyền này. Không cần quyền riêng.
//  - Ở mọi space (kể cả space không là thành viên, kể cả HR & FIN): xem space, xem / sửa / xoá Task, Project (key bên dưới). Không thêm quyền
//    khác (quản trị space, sprint, release, khách…).
//  - Chỉ CEO xem trang Đã xoá và khôi phục (máy chủ kiểm lại bằng isSystemCeoUser).
// Vai khác giữ nguyên quyền như cũ.

import { resolveSpacePermission, type AccessLevel } from "@/lib/space-permissions";

/** Key quyền space CEO có ở mọi space. */
export const CEO_SPACE_POWER_KEYS: ReadonlySet<string> = new Set(["space.view", "issue.edit", "issue.edit_own", "issue.delete", "issue.delete_own"]);

/** Mức `level` nằm trong quyền CEO ở mọi space không. */
export function ceoPowerAllows(level: AccessLevel): boolean {
  return CEO_SPACE_POWER_KEYS.has(resolveSpacePermission(level));
}

/** Phạm vi xem đã tính sẵn của người gọi (WorkViewScope) có đánh dấu CEO V6.3 không. */
export function scopeIsCeo(scope: { kind: string; ceo?: boolean } | null | undefined): boolean {
  return scope?.kind === "all" && scope.ceo === true;
}

export interface CeoCallerFacts {
  /** Đang chạy trong ngữ cảnh agent / bot làm thay người / MCP. */
  aiCaller: boolean;
  /** Enum User.role của người gọi. */
  role: string | null | undefined;
  /** session.user.workScope. */
  scope: { kind: string; ceo?: boolean } | null | undefined;
}

/** Người gọi là CEO V6.3 bấm trên Web / app (không bot, không agent / MCP). */
export function isCeoCallerOf(facts: CeoCallerFacts): boolean {
  return !facts.aiCaller && facts.role !== "SYSTEM" && scopeIsCeo(facts.scope);
}
