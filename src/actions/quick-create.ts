"use server";

// Nút "Tạo việc" nhanh ở góc dưới bên phải (EXC-1731): danh sách space tạo được User Story / Task, thành viên + sprint của space để
// chọn người làm / sprint, và tạo việc — tạo thật bằng createWorkItem (kiểm quyền tạo + người làm là thành viên), ở đây chỉ chặn thêm loại việc.

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertSpaceAccess } from "@/lib/authz";
import { buildSpaceMembership, decideSpaceAccess, fallbackRoleKey } from "@/lib/space-decision";
import { MEMBER_ROLE_KEY, OWNER_ROLE_KEY } from "@/lib/space-permissions";
import { isSystemAdmin } from "@/lib/permissions";
import { parseInput } from "@/lib/validations/goal";
import { isHiddenSpaceType } from "@/lib/space-types";
import { withAgentsLast } from "@/lib/system-users-server";
import { isCurrentSprint } from "@/lib/agent/sprint-scope";
import { createWorkItem } from "@/actions/work-items";
import {
  quickCreateCode,
  quickCreateDescription,
  quickCreateSprints,
  quickCreateTypes,
  type QuickCreateSpace,
  type QuickCreateSprint,
} from "@/lib/quick-create/quick-create-model";

export interface QuickCreateMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  isAgent: boolean;
}

export interface QuickCreateSpaceOptions {
  members: QuickCreateMember[];
  sprints: QuickCreateSprint[];
}

export interface QuickCreateResult {
  id: string;
  spaceId: string;
  code: string;
}

// Như ROLE_SELECT trong @/lib/permissions (không export) — đủ cho buildSpaceMembership.
const ROLE_SELECT = { id: true, key: true, name: true, permissions: true } as const;

const TYPE_DENIED = "Space này không có loại User Story / Task — chọn space khác";
const SPRINT_CLOSED = "Sprint này đã kết thúc — chọn sprint khác hoặc để trống";
// Đủ cho mọi space đang dùng (sprint chưa kết thúc thường chỉ vài cái); ô chọn có tìm kiếm.
const SPRINT_LIMIT = 60;

/**
 * Space người gọi được tạo việc (Thành viên trở lên; Người xem không có) VÀ có loại User Story / Task — spec mục 8, 9.
 * Nạp vai trò của mình ở mọi space trong 1 truy vấn rồi quyết định bằng hàm thuần (giống getSpaceMembership), không gọi
 * canAccessSpace từng space (1–2 truy vấn / space mỗi lần mở hộp). ADMIN được tạo ở mọi space (decideSpaceAccess).
 */
export async function listQuickCreateSpaces(): Promise<QuickCreateSpace[]> {
  const session = await requireAuth();
  const userId = session.user.id;
  const isAdmin = isSystemAdmin(session);
  const spaces = await db.space.findMany({
    where: isAdmin ? {} : { members: { some: { userId } } },
    select: {
      id: true,
      name: true,
      key: true,
      type: true,
      workItemTypes: { select: { id: true, name: true }, orderBy: { sortOrder: "asc" } },
      members: { where: { userId }, select: { role: true, spaceRole: { select: ROLE_SELECT } } },
      // Vai trò dự phòng khi thành viên chưa được gán vai trò (fallbackRoleKey: owner / member).
      spaceRoles: { where: { key: { in: [OWNER_ROLE_KEY, MEMBER_ROLE_KEY] } }, select: ROLE_SELECT },
    },
    orderBy: { name: "asc" },
  });
  return spaces
    .filter((s) => !isHiddenSpaceType(s.type))
    .filter((s) => {
      const member = s.members[0];
      const role = member
        ? (member.spaceRole ?? s.spaceRoles.find((r) => r.key === fallbackRoleKey(member.role)) ?? null)
        : null;
      const membership = member ? buildSpaceMembership(member.role, s.type, role) : null;
      return decideSpaceAccess({ userId, spaceId: s.id, isAdmin, membership }, "create");
    })
    .map((s) => ({ id: s.id, name: s.name, key: s.key, types: quickCreateTypes(s.workItemTypes) }))
    .filter((s) => s.types.length > 0);
}

/**
 * Lựa chọn theo space đã chọn: người làm (thành viên còn hoạt động — người thật trước, bot AI ở nhóm "Agent" cuối danh sách) và
 * sprint chưa kết thúc (sprint đang chạy đứng đầu). Đổi space là nạp lại.
 */
export async function listQuickCreateSpaceOptions(spaceId: string): Promise<QuickCreateSpaceOptions> {
  const session = await requireAuth();
  const id = await assertSpaceAccess(session, spaceId, "create");
  const [rows, sprints] = await Promise.all([
    db.spaceMember.findMany({
      where: { spaceId: id, user: { locked: false } },
      select: { user: { select: { id: true, name: true, avatarUrl: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    db.sprint.findMany({
      where: { spaceId: id, status: { not: "COMPLETED" } },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      take: SPRINT_LIMIT,
      select: { id: true, name: true, status: true, startDate: true, endDate: true },
    }),
  ]);
  return {
    members: await withAgentsLast(rows.map((r) => r.user)),
    sprints: quickCreateSprints(sprints.map((sp) => ({ ...sp, current: isCurrentSprint(sp) }))),
  };
}

// Giới hạn độ dài tên / mô tả để createWorkItem kiểm (một chỗ chuẩn); ở đây chỉ kiểm kiểu và chặn tên rỗng.
const createSchema = z.strictObject({
  spaceId: z.string().min(1).max(64),
  typeId: z.string().min(1).max(64),
  title: z.string().trim().min(1, "nhập tên việc"),
  description: z.string().optional(),
  assigneeId: z.string().min(1).max(64).optional(),
  sprintId: z.string().min(1).max(64).optional(),
  /** Ngày làm "YYYY-MM-DD" → startDate (ô "Start Date" ở màn chi tiết); createWorkItem kiểm ngày hợp lệ. */
  startDate: z.string().max(10).optional(),
});

/** Tạo User Story / Task (không Epic; có Sprint thì vào sprint đó, không thì vào Backlog) rồi trả mã để báo "Đã tạo <mã>". */
export async function quickCreateWorkItem(input: unknown): Promise<QuickCreateResult> {
  const session = await requireAuth();
  const data = parseInput(createSchema, input);
  const spaceId = await assertSpaceAccess(session, data.spaceId, "create");
  const type = await db.workItemType.findFirst({ where: { id: data.typeId, spaceId }, select: { name: true } });
  if (!type || quickCreateTypes([{ id: data.typeId, name: type.name }]).length === 0) throw new ActionError(TYPE_DENIED);
  // Sprint khác space do createWorkItem chặn; ở đây chặn thêm sprint đã kết thúc (ô chọn không có, nhưng hàm gọi thẳng được).
  if (data.sprintId) {
    const sprint = await db.sprint.findFirst({ where: { id: data.sprintId, spaceId }, select: { status: true } });
    if (sprint?.status === "COMPLETED") throw new ActionError(SPRINT_CLOSED);
  }
  const item = await createWorkItem({
    spaceId,
    typeId: data.typeId,
    title: data.title,
    // Editor trống ("<p></p>") không lưu làm mô tả.
    description: quickCreateDescription(data.description),
    assigneeId: data.assigneeId,
    sprintId: data.sprintId,
    startDate: data.startDate || undefined,
  });
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { key: true } });
  return { id: item.id, spaceId, code: quickCreateCode(space?.key ?? "", item.taskNumber) };
}
