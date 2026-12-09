import { agentRoute } from "@/lib/agent/api";
import { loadInbox } from "@/lib/agent/inbox";
import { parseWaitSeconds } from "@/lib/agent/pending";
import { isAgentStopped } from "@/lib/agent/control";

// GET /api/agent/v1/inbox[?wait=45] — { conversations } : cuộc nhắn riêng với bot còn tin của người chưa được trả lời (trong 6 giờ),
// kèm vài tin trước đó làm ngữ cảnh. Chỉ đọc. `wait` (giây, ≤ 45) = LONG-POLL như /pending: chưa có tin thì giữ kết nối, kiểm lại mỗi
// ~2 s, có tin là trả NGAY — máy chạy bot trả lời sau vài giây.
const POLL_EVERY_MS = 2000;

export const GET = agentRoute(async ({ session, request }) => {
  const deadline = Date.now() + parseWaitSeconds(request.nextUrl.searchParams.get("wait")) * 1000;
  for (;;) {
    // Bot đã dừng (OGS-83): không nhận tin mới — tin vẫn nằm chờ, bấm Chạy lại là bot thấy.
    const conversations = (await isAgentStopped(session.user.id)) ? [] : await loadInbox(session);
    if (conversations.length > 0 || Date.now() + POLL_EVERY_MS > deadline || request.signal.aborted) return { conversations };
    await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
  }
});
