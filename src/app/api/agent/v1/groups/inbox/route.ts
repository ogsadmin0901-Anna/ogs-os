import { agentRoute } from "@/lib/agent/api";
import { loadGroupInbox } from "@/lib/agent/group-inbox";
import { parseWaitSeconds } from "@/lib/agent/pending";
import { isAgentStopped } from "@/lib/agent/control";

// GET /api/agent/v1/groups/inbox[?wait=45] — { threads } : chuỗi chat trong các kênh nhóm bot là thành viên còn tin của người chưa được
// trả lời / bỏ qua (tin gốc trong 24 giờ), tối đa 10 chuỗi, chờ lâu nhất trước, kèm lịch sử chuỗi. Chỉ đọc. `wait` (giây, ≤ 45) =
// LONG-POLL như /inbox: chưa có tin thì giữ kết nối, kiểm lại mỗi ~2 s, có tin là trả NGAY.
const POLL_EVERY_MS = 2000;

export const GET = agentRoute(async ({ session, request }) => {
  const deadline = Date.now() + parseWaitSeconds(request.nextUrl.searchParams.get("wait")) * 1000;
  for (;;) {
    // Bot đã dừng (OGS-83): không nhận tin mới — tin vẫn nằm chờ, bấm Chạy lại là bot thấy.
    const threads = (await isAgentStopped(session.user.id)) ? [] : await loadGroupInbox(session);
    if (threads.length > 0 || Date.now() + POLL_EVERY_MS > deadline || request.signal.aborted) return { threads };
    await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
  }
});
