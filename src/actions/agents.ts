"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { ENUM_ROLE_TO_KEY } from "@/lib/rbac/catalog";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { isAgentSpaceRole, memoryAccess, type MemoryAccess } from "@/lib/agent/agent-admin-model";
import { addSpaceMemberWithRole } from "@/actions/space-roles";
import { removeSpaceMember } from "@/actions/spaces";
import { toRunConfig, type AgentRunConfig } from "@/lib/agent/model-label";
import { humanUserWhere } from "@/lib/system-users";
import { isGatewayBot } from "@/lib/agent/os-actions-model";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";

// Quản trị agent AI (Users → Agent AI → Cài đặt). CHỈ global ADMIN. Agent được tạo + cài token ở phía hệ thống (server agent) — màn này
// chỉ huấn luyện / bổ sung agent có sẵn, KHÔNG tạo agent, KHÔNG cấp / thu hồi token.
// Agent = 1 User role SYSTEM (đăng nhập web không được — mật khẩu ngẫu nhiên không ai biết) + token Bearer riêng. Phân quyền = vai trò của agent trong từng space (Người xem / Thành viên / Quản lý)
// — gán qua đúng action của trang thành viên space (addSpaceMemberWithRole / removeSpaceMember), nên kiểm quyền + log như người thật.
// Quyền memory theo vai trò: lib/agent/agent-admin-model.ts (memoryAccess) / lib/agent/memory.ts.
// "Toàn quyền" (setAgentFullAccess) = vai trò hệ thống ADMIN cho bot (vd trợ lý của sếp): đọc / tạo / sửa / xoá việc ở MỌI space như Admin
// (lib/agent/task-write.ts). Tắt = về SYSTEM, chỉ còn quyền theo vai trò trong từng space ở trên. Bot ADMIN vẫn hiện ở đây vì có token agent.

/** Cả mục Agent AI: trang Kiến thức (cột "Xem theo") + Cài đặt. */
const PAGE = "/users/agents";

async function requireAgentAdmin() {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError("Chỉ Admin mới quản lý agent AI");
  return session;
}

/** Agent theo id — không phải agent thì từ chối. */
async function loadAgent(agentId: unknown) {
  const id = assertId(agentId, "Mã agent");
  const user = await db.user.findFirst({ where: { AND: [{ id }, AGENT_WHERE] }, select: { id: true, role: true, locked: true, name: true, username: true } });
  if (!user) throw new ActionError("Agent không tồn tại");
  return user;
}

// ---------- Đọc ----------

export interface AgentSpaceView {
  spaceId: string;
  spaceKey: string;
  spaceName: string;
  roleKey: string;
  roleName: string;
  memory: MemoryAccess;
}

export interface AgentView {
  id: string;
  name: string;
  username: string;
  /** Ảnh đại diện (bot agent: đầu robot theo vai — public/agents/<vai>.svg). */
  avatarUrl: string | null;
  locked: boolean;
  /** Toàn quyền = vai trò hệ thống ADMIN: mọi space, đọc / tạo / sửa / xoá việc như Admin. */
  fullAccess: boolean;
  createdAt: string;
  spaces: AgentSpaceView[];
  /** Đã có token nào từng gọi OS (lastUsedAt) — false = agent chưa được cài / chưa chạy. */
  hasRun: boolean;
  /** Số memory agent đã lưu (mọi trạng thái). */
  memoryCount: number;
  /** Model · mức suy nghĩ · trần lượt từng bản chạy (hồ sơ vai bộ chạy báo), theo tên bản chạy; [] = chưa báo. */
  configs: AgentRunConfig[];
  /**
   * Người điều khiển bot (bảng agent_controller): chỉ những người này ra lệnh được cho bot làm mọi chức năng OS trong phạm vi quyền
   * của bot ở trên (thêm / sửa / xoá chờ người đó trả lời "Đồng ý") — src/lib/agent/os-gateway.ts.
   */
  controllers: AgentPersonOption[];
}

export interface AgentPersonOption {
  id: string;
  name: string;
  username: string;
}

export interface AgentSpaceOption {
  id: string;
  key: string;
  name: string;
}

export async function listAgents(): Promise<{ agents: AgentView[]; spaces: AgentSpaceOption[]; people: AgentPersonOption[] }> {
  await requireAgentAdmin();
  const [bots, spaces, memoryCounts, people] = await Promise.all([
    db.user.findMany({
      where: AGENT_WHERE,
      orderBy: [{ locked: "asc" }, { name: "asc" }],
      select: {
        id: true,
        role: true,
        name: true,
        username: true,
        avatarUrl: true,
        locked: true,
        createdAt: true,
        agentTokens: { where: { lastUsedAt: { not: null } }, take: 1, select: { id: true } },
        agentRoleProfiles: {
          orderBy: { agentName: "asc" },
          select: { agentName: true, model: true, effort: true, limits: true, reportedAt: true },
        },
        agentControllersOfBot: { orderBy: { createdAt: "asc" }, select: { user: { select: { id: true, name: true, username: true } } } },
        spaceMembers: {
          orderBy: { space: { key: "asc" } },
          select: { space: { select: { id: true, key: true, name: true } }, spaceRole: { select: { key: true, name: true, permissions: true } } },
        },
      },
    }),
    db.space.findMany({ orderBy: { key: "asc" }, select: { id: true, key: true, name: true } }),
    db.agentMemory.groupBy({ by: ["createdById"], where: { createdBy: AGENT_WHERE }, _count: { _all: true } }),
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, orderBy: { name: "asc" }, select: { id: true, name: true, username: true } }),
  ]);
  const countBy = new Map(memoryCounts.map((c) => [c.createdById, c._count._all]));
  return {
    spaces,
    people,
    agents: bots.map((b) => ({
      id: b.id,
      name: b.name,
      username: b.username,
      avatarUrl: b.avatarUrl,
      locked: b.locked,
      fullAccess: b.role === "ADMIN",
      createdAt: b.createdAt.toISOString(),
      memoryCount: countBy.get(b.id) ?? 0,
      configs: b.agentRoleProfiles.map(toRunConfig).sort((x, y) => x.agentName.localeCompare(y.agentName, "vi", { numeric: true })),
      spaces: b.spaceMembers.map((m) => ({
        spaceId: m.space.id,
        spaceKey: m.space.key,
        spaceName: m.space.name,
        roleKey: m.spaceRole?.key ?? "member",
        roleName: m.spaceRole?.name ?? "Thành viên",
        memory: memoryAccess(m.spaceRole?.permissions ?? []),
      })),
      hasRun: b.agentTokens.length > 0,
      controllers: b.agentControllersOfBot.map((c) => c.user),
    })),
  };
}

// ---------- Ghi ----------

/** Gán / đổi vai trò của agent trong 1 space; roleKey null = gỡ agent khỏi space. */
export async function setAgentSpaceRole(agentId: string, spaceId: string, roleKey: string | null): Promise<void> {
  await requireAgentAdmin();
  const agent = await loadAgent(agentId);
  const sid = assertId(spaceId, "Space");
  if (roleKey === null) {
    await removeSpaceMember(sid, agent.id);
  } else {
    if (!isAgentSpaceRole(roleKey)) throw new ActionError("Vai trò phải là Người xem / Thành viên / Quản lý");
    if (agent.locked) throw new ActionError("Agent đang tắt — bật lại trước");
    await addSpaceMemberWithRole(sid, agent.id, roleKey);
  }
  revalidatePath(PAGE, "layout");
}

/**
 * Thêm / bớt người điều khiển bot: người được ra lệnh cho bot làm mọi chức năng OS trong phạm vi quyền của bot (cổng toàn quyền —
 * src/lib/agent/os-gateway.ts). CHỈ Agent Kế Toán; thêm được nhiều người; chỉ nhân viên thật (không phải bot / tài khoản hệ thống).
 */
export async function setAgentController(agentId: string, userId: string, on: boolean): Promise<void> {
  const session = await requireAgentAdmin();
  const agent = await loadAgent(agentId);
  if (!isGatewayBot(agent.username)) throw new ActionError("Người điều khiển chỉ dành cho Agent Kế Toán và Agent Sales Admin");
  const uid = assertId(userId, "Người điều khiển");
  if (on === true) {
    const person = await db.user.findFirst({ where: { AND: [{ id: uid, locked: false }, humanUserWhere()] }, select: { id: true } });
    if (!person) throw new ActionError("Chỉ chọn được nhân viên đang làm việc");
    await db.agentController.upsert({
      where: { botUserId_userId: { botUserId: agent.id, userId: uid } },
      create: { botUserId: agent.id, userId: uid, createdById: session.user.id },
      update: {},
    });
  } else {
    await db.agentController.deleteMany({ where: { botUserId: agent.id, userId: uid } });
  }
  revalidatePath(PAGE, "layout");
}

/** Tắt agent = mọi token mất hiệu lực ngay (xác thực token loại user bị khoá); bật lại = token còn hạn dùng lại được. */
export async function setAgentLocked(agentId: string, locked: boolean): Promise<void> {
  await requireAgentAdmin();
  const agent = await loadAgent(agentId);
  await db.user.update({ where: { id: agent.id }, data: { locked: locked === true } });
  revalidatePath(PAGE, "layout");
}

/**
 * Bật / tắt "Toàn quyền" cho agent: vai trò hệ thống ADMIN ↔ SYSTEM (+ đồng bộ dòng role "admin" ở ma trận /roles như trang Users).
 * Bật: bot đọc / tạo / sửa / xoá việc ở MỌI space. Tắt: bot chỉ còn quyền theo vai trò trong từng space đã gán ở màn này.
 */
export async function setAgentFullAccess(agentId: string, on: boolean): Promise<void> {
  const session = await requireAgentAdmin();
  const agent = await loadAgent(agentId);
  if (agent.id === session.user.id) throw new ActionError("Không tự đổi quyền của chính mình");
  const next = on === true ? "ADMIN" : "SYSTEM";
  if (agent.role === next) return;
  const adminRole = await db.role.findFirst({ where: { isSystem: true, key: ENUM_ROLE_TO_KEY.ADMIN }, select: { id: true } });
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: agent.id }, data: { role: next } });
    // OGS-421: bật / tắt Toàn quyền là đổi vai hệ thống → nhật ký user.role.set (cùng transaction).
    await writeAuditLog(tx, {
      actorId: session.user.id,
      action: AUDIT_ACTIONS.userRoleSet,
      entityType: "user",
      entityId: agent.id,
      before: { role: agent.role },
      after: { role: next },
    });
    if (!adminRole) return;
    if (next === "ADMIN") {
      await tx.userRoleAssignment.upsert({
        where: { userId_roleId: { userId: agent.id, roleId: adminRole.id } },
        create: { userId: agent.id, roleId: adminRole.id },
        update: {},
      });
    } else {
      await tx.userRoleAssignment.deleteMany({ where: { userId: agent.id, roleId: adminRole.id } });
    }
  });
  revalidatePath(PAGE, "layout");
  revalidatePath("/roles");
}
