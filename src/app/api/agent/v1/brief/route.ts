import { agentRoute } from "@/lib/agent/api";
import { buildBrief } from "@/lib/agent/brief";

// GET /api/agent/v1/brief[?space=KEY][&detail=1] — số liệu cho bản tin quản lý (bot "Trợ lý" của anh Thắng, quản lý product): sprint tuần này + tiến độ,
// việc xong gần đây, quá hạn, đứng im, chờ người trả lời, tải việc theo người, việc thiếu người làm / hạn. Chỉ ĐỌC; chỉ space Scrum bot
// là thành viên. detail=1 → kèm danh sách mọi việc trong sprint tuần này (để trả lời "ai đang làm gì"). overdue=all → danh sách quá hạn
// tới 200 việc (nhắc từng người có việc quá hạn).
// `for=<username>` (người vừa nhắn hỏi bot): số liệu theo quyền của người đó, trong các space của bot.
export const GET = agentRoute(
  async ({ session, request, scopeUserId }) => {
    const q = request.nextUrl.searchParams;
    return buildBrief(session, {
      spaceKey: q.get("space") ?? undefined,
      detail: q.get("detail") === "1",
      scopeUserId,
      overdueAll: q.get("overdue") === "all",
    });
  },
  { allowAsker: true },
);
