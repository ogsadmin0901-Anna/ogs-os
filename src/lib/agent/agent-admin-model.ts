// Quản trị agent AI (Users → Agent AI, chỉ ADMIN): nhãn vai trò + tính quyền memory theo vai trò space cho src/actions/agents.ts. THUẦN — có test.
//
// Phân quyền = vai trò của agent trong từng space (phòng ban / dự án), như người thật (docs/SPACE-ROLES.md). Bot KHÔNG phải ADMIN, qua
// /api/agent/v1 (đã soát 2026-11-18 — ma trận mặc định lib/space-permissions.ts DEFAULT_ROLE_MATRIX):
//   - Không có vai trò: không thấy việc của space; chỉ đọc kiến thức dùng chung.
//   - Người xem  (viewer)  : đọc việc + kiến thức của space. Không bình luận, không ghi gì.
//   - Thành viên (member)  : + bình luận / hỏi, ghi bài học CHỜ DUYỆT; cập nhật việc CỦA MÌNH (tạo / được giao / phụ trách): mô tả,
//                            bước dây chuyền, file, tiến độ subtask, giao lại cho người (issue.edit_own).
//   - Quản lý    (manager) : như Thành viên, cập nhật cả việc của người khác (issue.edit — agent kiểm Review / UI-UX / Tester).
//   Cả 3: KHÔNG tạo việc, KHÔNG sửa trường cấu trúc (tên, người làm, sprint…), KHÔNG xoá (lib/agent/task-write.ts: tạo / sửa = bot ADMIN
//   hoặc token canPlan trong dự án bot lên plan; xoá = CHỈ bot ADMIN). "Toàn quyền" = vai trò hệ thống ADMIN: mọi space như Admin.
// Bot KHÔNG BAO GIỜ sửa / duyệt / lưu trữ / gắn ảnh kiến thức — chỉ người (ADMIN) làm ở tab Training (Training Agent, 2026-11-10).
// Quyết định thật nằm ở lib/agent/memory.ts (space.view / issue.create) — memoryAccess() dưới đây chỉ để hiển thị.

import { isSpacePermission, withImpliedPermissions } from "@/lib/space-permissions";

export const AGENT_SPACE_ROLES = ["viewer", "member", "manager"] as const;
export type AgentSpaceRole = (typeof AGENT_SPACE_ROLES)[number];

export const AGENT_SPACE_ROLE_LABEL: Record<AgentSpaceRole, string> = {
  viewer: "Người xem — chỉ đọc",
  member: "Thành viên — cập nhật việc của mình",
  manager: "Quản lý — cập nhật cả việc người khác",
};

export function isAgentSpaceRole(value: unknown): value is AgentSpaceRole {
  return typeof value === "string" && (AGENT_SPACE_ROLES as readonly string[]).includes(value);
}

// ---------- Hiển thị ----------

export interface MemoryAccess {
  read: boolean;
  write: boolean;
  manage: boolean;
}

/** Quyền memory của 1 vai trò space (đúng luật lib/agent/memory.ts): đọc = space.view, ghi = issue.create, quản lý = issue.edit. */
export function memoryAccess(rolePermissions: readonly string[]): MemoryAccess {
  const perms = new Set<string>(withImpliedPermissions(rolePermissions.filter(isSpacePermission)));
  perms.add("space.view"); // thành viên nào cũng xem được space
  return { read: perms.has("space.view"), write: perms.has("issue.create"), manage: perms.has("issue.edit") };
}

export function memoryAccessLabel(a: MemoryAccess): string {
  // Bot không duyệt kiến thức (chỉ người, tab Kiến thức) — Quản lý hiển thị như Thành viên. Ghi rõ "Kiến thức:" — ô vai trò bên cạnh
  // đã nói phần việc, "Chỉ đọc" trơn dễ hiểu nhầm.
  if (a.write || a.manage) return "Kiến thức: đọc + ghi bài học";
  return "Kiến thức: chỉ đọc";
}
