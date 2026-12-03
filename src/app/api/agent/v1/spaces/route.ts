import { agentRoute } from "@/lib/agent/api";
import { listAgentSpaces } from "@/lib/agent/tasks";

// GET /api/agent/v1/spaces — các space bot vào được + vai trò của bot (toàn quyền → mọi space, role "admin"). Phân quyền ở Users → Agent AI.
export const GET = agentRoute(async ({ session }) => listAgentSpaces(session));
