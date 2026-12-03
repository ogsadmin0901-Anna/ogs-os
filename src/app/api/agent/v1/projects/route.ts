import { agentRoute } from "@/lib/agent/api";
import { listAgentProjects } from "@/lib/agent/projects";

// GET /api/agent/v1/projects[?mine=1] — dự án trong các space bot xem được (mine=1: chỉ dự án chọn bot ở ô "Agent lên plan"), mới nhất trước, tối đa 100.
// Mỗi dự án: id, name, spaceKey, startDate / endDate (YYYY-MM-DD), productName, ownerUsername (PIC — người), plannerUsername (Agent lên plan), planStatus, epicCount,
// targetCount, url. Chi tiết + chỉ tiêu: GET /projects/<id>. Luồng Agent PO: docs/agent-pipeline/README.md.
export const GET = agentRoute(async ({ session, request }) =>
  listAgentProjects(session, { mine: request.nextUrl.searchParams.get("mine") === "1" }),
);
