import type { Prisma } from "@prisma/client";
import { SYSTEM_USERNAMES } from "@/lib/system-users";

/** Agent = User role SYSTEM, hoặc role ADMIN có token agent (bot được bật "Toàn quyền"). Người thường (kể cả Admin không có token agent)
 *  không phải agent. Tài khoản hệ thống (username "admin" — SYSTEM_USERNAMES) KHÔNG BAO GIỜ là agent, kể cả khi lỡ có token: không để
 *  nút "Toàn quyền" / "Khoá" ở Users → Agent AI hạ quyền hay khoá mất tài khoản quản trị. Dùng chung cho Users → Agent AI
 *  (actions/agents.ts, actions/agent-hub.ts, actions/agent-usage.ts, lib/agent/live-board.ts). */
export const AGENT_WHERE = {
  AND: [
    { username: { notIn: [...SYSTEM_USERNAMES] } },
    { OR: [{ role: "SYSTEM" }, { role: "ADMIN", agentTokens: { some: {} } }] },
  ],
} satisfies Prisma.UserWhereInput;
