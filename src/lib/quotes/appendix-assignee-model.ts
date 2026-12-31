// OGS-218 — chọn người làm việc "Soạn phụ lục" tự sinh khi lưu xác nhận đúng báo giá (quote-server.ts planAppendixTask). Điều kiện Prisma
// THUẦN (không import db) — test: appendix-assignee-model.test.ts. Tách khỏi quote-model.ts (file đó vào cả bundle trình duyệt).

import type { Prisma } from "@prisma/client";
import { humanUserWhere } from "@/lib/system-users";
import { v63RoleKeysWith, v63RolesWith } from "@/lib/rbac/v63-model";

/** Vai trò V6.3 nhận việc Soạn phụ lục (OGS-218). */
export const APPENDIX_ASSIGNEE_V63_ROLE = "fin" as const;

/**
 * Người làm việc Soạn phụ lục (OGS-218, Anna chốt Q2 = A): người có vai Finance V6.3 (cột v63_role = fin, hoặc role v63_fin), người thật
 * (không phải tài khoản hệ thống / bot, không có token agent), chưa khoá. Nhiều người → tài khoản tạo sớm nhất (APPENDIX_ASSIGNEE_ORDER).
 * Không cần là thành viên space HR & FIN, không tự thêm vào space. Không có ai → việc để trống người làm như trước.
 */
export function appendixAssigneeWhere(): Prisma.UserWhereInput {
  return {
    AND: [
      humanUserWhere(),
      { locked: false, accountStatus: { not: "LOCKED" }, agentTokens: { none: {} } },
      {
        OR: [
          // OGS-226: gồm vai gộp Tài chính & Nhân sự (v63RolesWith / v63RoleKeysWith).
          { v63Role: { in: v63RolesWith(APPENDIX_ASSIGNEE_V63_ROLE) } },
          // OGS-329: vai Finance nằm trong danh sách nhiều vai (v63_roles).
          { v63Roles: { hasSome: v63RolesWith(APPENDIX_ASSIGNEE_V63_ROLE) } },
          { roleAssignments: { some: { role: { key: { in: v63RoleKeysWith(APPENDIX_ASSIGNEE_V63_ROLE) } } } } },
        ],
      },
    ],
  };
}

export const APPENDIX_ASSIGNEE_ORDER: Prisma.UserOrderByWithRelationInput[] = [{ createdAt: "asc" }, { id: "asc" }];
