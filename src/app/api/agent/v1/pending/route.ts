import { agentRoute, AgentApiError } from "@/lib/agent/api";
import { hasPendingWork, parsePendingRoles, parseWaitSeconds, type PendingKind } from "@/lib/agent/pending";
import { parseMine, parseSprintScope } from "@/lib/agent/sprint-scope";
import { pendingWork } from "@/lib/agent/questions";
import { isAgentStopped } from "@/lib/agent/control";
import { stoppedPendingWork } from "@/lib/agent/control-model";

// GET /api/agent/v1/pending?assignee=<username>[&wait=45][&sprint=current][&mine=<bot>,<chủ bot>][&roles=review,uiux][&summary=1]
// → { pm, dev, review, uiux, tester, research, plan, discovery, adopt, feedback, summary, summaryBackfill, unstarted, tasks } : số việc mỗi
// vai cần làm tiếp ngay. Chỉ đọc.
// - pm / dev: PM-AI (Agent PO) / DEV-AI; pm vẫn CỘNG `unstarted` như bản cũ (bot đang chạy không hỏng).
// - review / uiux / tester: task đang ở ai:cho-review / ai:cho-uiux / ai:cho-kiem-thu (Agent Review Code / UI/UX / Tester). Agent DEV
//   được báo lại (dev) khi agent kiểm trả US về ai:dang-code bằng bình luận "🤖 REVIEW-AI / UIUX-AI / TEST-AI …".
// - Agent hỏi nhau: task ở ai:dev-cho-tra-loi / ai:cho-lam-ro mà bình luận BOT mới nhất có mũi tên ("🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY")
//   → việc (và tasks[].role) của vai người nhận: pm / dev / uiux / tester / research. research chỉ có việc theo đường này.
// - plan: số dự án chọn bot lên plan (đã có chỉ tiêu) có plan chưa lên (planStatus null), người nhờ đề xuất thêm / sửa (can-sua), hoặc có
//   ≥ 1 việc PO đề xuất người vừa "Góp ý" (planState can-sua) — việc của Agent PO. Chỉ token canPlan; bot khác luôn 0.
// - discovery / adopt: mục Discovery Agent PO cần chấm điểm / mục "Làm ngay" chờ PO đưa vào dự án (GET /discovery?scope=score|adopt).
//   Chỉ token canPlan; bot khác luôn 0.
// - feedback: mục bảng Feedback Agent PO cần chấm + viết spec (GET /feedback?scope=score). Chỉ token canPlan của bot làm cho bảng
//   (bot canPlan có username nhỏ nhất); bot khác luôn 0. Bộ chạy cũ không xin `feedback` trong roles= vẫn chạy như cũ.
// - summary / summaryBackfill (chỉ khi gửi summary=1, token canPlan; không gửi → 0): việc dây chuyền Xong (ai:xong + DONE) bot này viết
//   "Tổng kết việc" mà chưa có — Xong ≤ 14 ngày / cũ hơn. summaryBackfill KHÔNG đánh thức long-poll (bộ chạy làm khi rảnh, có trần mỗi
//   giờ). Danh sách + dữ kiện: GET /memory/summaries (lib/agent/summary-queue.ts).
// - unstarted: việc giao cho `assignee` chưa vào dây chuyền (listUnstartedTasks) — Agent Dev nhận thẳng US người giao (luồng 2).
// - Việc giao thẳng cho bot gọi khi bot là PO / Review / UI/UX / Tester / Research (vai theo hồ sơ vai, không cần nhãn ai:*): cộng vào
//   pm / review / uiux / tester / research, tasks[] có `state: null, direct: true` (lib/agent/direct-work.ts). Bot Dev không có.
// sprint=current → việc mới chưa nhận chỉ tính US trong sprint tuần này (xem listUnstartedTasks).
// mine=… → chỉ tính task trong dây chuyền được giao cho các username này (nhiều bot cùng 1 space không giẫm việc nhau). US vẫn giao
// cho Agent Dev khi qua các bước kiểm → agent kiểm KHÔNG gửi mine (hoặc gửi username Agent Dev).
// `wait` (giây, ≤ 45) = LONG-POLL: chưa có việc thì giữ kết nối, kiểm lại mỗi ~2 s, có việc (vd người vừa lưu bình luận / bấm trả lời)
// là trả NGAY — máy chạy agent giữ sẵn 1 kết nối nên AI bắt tay làm sau vài giây, không phải đợi lượt hỏi kế tiếp. Mặc định trả ngay
// khi BẤT KỲ loại nào (pm, dev, review, uiux, tester, plan) > 0; `roles=` → chỉ trả sớm khi các loại đó > 0 (agent chỉ làm 1 vai không bị
// đánh thức liên tục vì việc của vai khác — vd task nằm ai:cho-review suốt lúc Agent Review đang đọc). Dữ liệu trả về vẫn đủ mọi loại.
// Bot ĐÃ DỪNG (Data Hub → Agent Control, OGS-83): mọi số = 0, tasks rỗng, kèm agentStopped: true — vẫn giữ long-poll tới hết `wait`
// (kiểm lại cờ mỗi ~2 s: bấm Chạy lại là trả việc ngay), bộ chạy không quay vòng gọi liên tục.
const POLL_EVERY_MS = 2000;

/** `?roles=` sai tên vai → 400 (gõ sai thì báo ngay, không âm thầm chờ đủ 45 s). */
function rolesParam(raw: string | null): PendingKind[] | null {
  try {
    return parsePendingRoles(raw);
  } catch (err) {
    throw new AgentApiError(400, err instanceof Error ? err.message : "roles không hợp lệ");
  }
}

export const GET = agentRoute(async ({ session, request, canPlan }) => {
  const q = request.nextUrl.searchParams;
  const assignee = q.get("assignee")?.trim() || undefined;
  const currentSprint = parseSprintScope(q.get("sprint"));
  const mine = parseMine(q.get("mine"));
  const roles = rolesParam(q.get("roles"));
  const summary = q.get("summary") === "1";
  const deadline = Date.now() + parseWaitSeconds(q.get("wait")) * 1000;
  for (;;) {
    if (await isAgentStopped(session.user.id)) {
      if (Date.now() + POLL_EVERY_MS > deadline || request.signal.aborted) return stoppedPendingWork();
      await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
      continue;
    }
    const work = await pendingWork(session, { assignee, currentSprint, mine, canPlan, summary });
    if (hasPendingWork(work, roles) || Date.now() + POLL_EVERY_MS > deadline || request.signal.aborted) return work;
    await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
  }
});
