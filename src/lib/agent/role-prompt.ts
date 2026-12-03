import "server-only";
import { db } from "@/lib/db";
import { roleMatchValues, type AgentRoleName } from "@/lib/agent/memory-model";

// File vai trò sửa trên OS — phần đọc DB cho bộ chạy (GET /api/agent/v1/role-prompt). Luật: role-prompt-model.ts. Ghi: actions/agent-role-prompts.ts.

/** Bản đang dùng của vai (null = bộ chạy dùng file gốc). "po" khớp cả "pm" cũ. */
export async function activeRolePrompt(role: AgentRoleName): Promise<{ id: string; contentMd: string } | null> {
  return db.agentRolePrompt.findFirst({
    where: { role: { in: roleMatchValues(role) }, active: true },
    orderBy: { createdAt: "desc" },
    select: { id: true, contentMd: true },
  });
}
