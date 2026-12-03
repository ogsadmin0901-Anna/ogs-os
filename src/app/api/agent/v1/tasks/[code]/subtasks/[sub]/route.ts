import { updateSubItem } from "@/actions/work-items";
import { setTaskProgress } from "@/actions/work-week";
import { agentRoute, AgentApiError, readJson } from "@/lib/agent/api";
import { BOT_SUBTASK_PERCENT_MAX, resolveBotSubtask } from "@/lib/agent/tasks";

// POST /api/agent/v1/tasks/KEY-12/subtasks/KEY-13 { percent } — bot ghi % tiến độ subtask của mình (0..90) để lịch đội / KPI thấy
// việc đang chạy tới đâu. > 0% mà subtask còn TO DO → Đang làm. 100% (Xong) KHÔNG ghi ở đây: tự đóng khi người test đạt (ai:xong).
// Chỉ subtask giao cho bot (hoặc chưa giao ai mà việc cha giao cho bot) — xem resolveBotSubtask. Đi qua đúng action của người.
export const POST = agentRoute<{ code: string; sub: string }>(async ({ session, request, params }) => {
  const body = await readJson(request);
  const percent = Number(body.percent);
  if (!Number.isFinite(percent) || percent < 0 || percent > BOT_SUBTASK_PERCENT_MAX) {
    throw new AgentApiError(400, `percent phải là số 0..${BOT_SUBTASK_PERCENT_MAX} (100% tự có khi người test đạt)`);
  }
  const sub = await resolveBotSubtask(session, params.code, params.sub);
  if (percent > 0 && sub.status === "TODO") await updateSubItem(sub.id, { status: "IN_PROGRESS" });
  const res = await setTaskProgress({ kind: "subtask", id: sub.id, percent: Math.round(percent) });
  return { code: params.sub, progress: res.progress, status: res.status };
});
