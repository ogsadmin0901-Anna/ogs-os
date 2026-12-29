import type { Prisma } from "@prisma/client";
import { MEMBER_ROLE_KEY } from "@/lib/space-permissions";
import { GENERAL_SPACE_KEY } from "@/lib/tasks/task-area-model";
import { SIMPLE_SPACE_TYPE } from "@/lib/space-types";

// OGS-355 — space General (mã GEN, loại SIMPLE — mẫu "Đơn giản"): mọi người dùng có vai V6.3 là thành viên. Người được gán vai V6.3 tự
// thành thành viên (vai Thành viên); đã là thành viên thì giữ nguyên (không thêm trùng, không đổi vai). Gỡ vai KHÔNG xoá khỏi space.
// Người dùng cũ được thêm 1 lần bằng prisma/sql/2026-12-29-ogs355-2-space-general.sql.
// Nhận transaction (dùng được cả server lẫn script — src/lib/rbac/v63-admin.ts), không import db của app.

/**
 * Thêm `userId` vào space General nếu chưa là thành viên. Chưa có space General loại SIMPLE (DB mới chưa chạy SQL / đã quay lui về CRM) →
 * không làm gì. Trả id space General (null = không có).
 */
export async function ensureGeneralSpaceMember(tx: Prisma.TransactionClient, userId: string): Promise<string | null> {
  const space = await tx.space.findFirst({
    where: { key: { equals: GENERAL_SPACE_KEY, mode: "insensitive" }, type: SIMPLE_SPACE_TYPE },
    select: { id: true, spaceRoles: { where: { key: MEMBER_ROLE_KEY }, select: { id: true }, take: 1 } },
  });
  if (!space) return null;
  await tx.spaceMember.createMany({
    data: [{ spaceId: space.id, userId, role: "MEMBER", spaceRoleId: space.spaceRoles[0]?.id ?? null }],
    skipDuplicates: true,
  });
  return space.id;
}
