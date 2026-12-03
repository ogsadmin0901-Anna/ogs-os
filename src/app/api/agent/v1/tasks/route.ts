import { agentRoute, AgentApiError, readJson } from "@/lib/agent/api";
import { parseMine, parseSprintScope } from "@/lib/agent/sprint-scope";
import { browseTasks, listTasks, listUnstartedTasks } from "@/lib/agent/tasks";
import { BrowseQueryError, parseBrowseQuery } from "@/lib/agent/task-browse";
import { createTaskForAgent } from "@/lib/agent/task-write";

// POST /api/agent/v1/tasks { space, title, type?, description? (Markdown), status?, priority?, assignee? (username), parent? (KEY-12),
// sprint? ("current" | tên sprint), points?, estimate?, deadline? / startDate? / endDate? (YYYY-MM-DD), labels? (nhãn thường, ≤ 10,
// không "ai:*"), project? (id dự án → tạo Epic gắn dự án; type mặc định Epic), targets? (id chỉ tiêu của dự án đó, chỉ đi cùng project) }
// — tạo task, trả chi tiết task mới. Bot vai trò ADMIN: mọi việc. Token canPlan (Agent PO): chỉ Epic của dự án bot lên plan (có
// `project`) và US / Task có `parent` là Epic đó, khi plan đang lên (dang-len-plan / can-sua / cho-duyet — plan chưa bắt đầu thì gọi
// POST /projects/<id>/plan {to:"dang-len-plan"} trước) (lib/agent/plan-scope.ts). Quyền tạo trong space như người thật.
export const POST = agentRoute(async ({ session, request, canPlan }) => createTaskForAgent(session, await readJson(request), { canPlan }));

// GET /api/agent/v1/tasks?state=ai:moi&space=KEY&limit=20 — task đang ở 1 trạng thái dây chuyền ("*" hoặc bỏ trống = mọi trạng thái ai:*),
// cũ nhất trước. Chỉ trả task bot được xem. &mine=<bot>,<chủ bot> → chỉ task được giao cho các username này.
// GET /api/agent/v1/tasks?unstarted=1&assignee=<username>[&space=KEY&sinceDays=30&limit=5] — việc được giao cho người đó mà
// dây chuyền chưa nhận (TO DO, chưa có nhãn ai:*, tạo hoặc được giao trong sinceDays ngày, không nằm trong plan chưa duyệt, space
// Scrum, không phải Epic). Thêm &sprint=current → chỉ việc trong sprint tuần này (đang chạy / khoảng ngày chứa hôm nay), chưa DONE,
// không giới hạn ngày tạo.
// GET /api/agent/v1/tasks?all=1[&space=KEY&status=TODO,IN_PROGRESS&assignee=<username|none>&q=<chữ / KEY-12>&sprint=current&limit=20]
// — MỌI việc bot xem được (không chỉ nhãn ai:*), mới cập nhật trước. Bot toàn quyền thấy mọi space (lib/agent/task-browse.ts).
export const GET = agentRoute(async ({ session, request }) => {
  const q = request.nextUrl.searchParams;
  if (q.get("all") === "1") {
    try {
      return await browseTasks(session, parseBrowseQuery((name) => q.get(name)));
    } catch (err) {
      if (err instanceof BrowseQueryError) throw new AgentApiError(400, err.message);
      throw err;
    }
  }
  const num = (name: string) => {
    const n = Number(q.get(name));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  if (q.get("unstarted") === "1") {
    const assignee = q.get("assignee")?.trim();
    if (!assignee) throw new AgentApiError(400, "Thiếu assignee (username người được giao việc)");
    return listUnstartedTasks(session, { assignee, spaceKey: q.get("space") ?? undefined, sinceDays: num("sinceDays"), limit: num("limit"),
      currentSprint: parseSprintScope(q.get("sprint")),
    });
  }
  return listTasks(session, { state: q.get("state") ?? undefined, spaceKey: q.get("space") ?? undefined, limit: num("limit"), mine: parseMine(q.get("mine")) });
});
