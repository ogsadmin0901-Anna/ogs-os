import { agentRoute, readJson, requireString } from "@/lib/agent/api";
import { transitionTask } from "@/lib/agent/tasks";

// POST /api/agent/v1/tasks/KEY-12/state { to, from?, approvalCommentId? } — đổi nhãn trạng thái dây chuyền (src/lib/agent/pipeline.ts).
// `from` = trạng thái mình tin là đang có: lệch → 409 (cách NHẬN VIỆC an toàn khi 2 AI chạy song song).
// `to: "ai:spec-san-sang"` cần approvalCommentId = bình luận "DUYỆT SPEC" của NGƯỜI — trừ token đặt autoApproveSpec (bot tự chốt spec
// khi đã hỏi xong người đưa ra US; khi đó được đi thẳng ai:dang-phan-tich → ai:spec-san-sang).
// Luồng 2: US chưa có nhãn ai:* → `to: "ai:dang-code"` (from null) khi NGƯỜI giao thẳng US cho chính bot, US không nằm trong plan dự án
// chưa duyệt — server tự kiểm (lib/agent/direct-assign.ts), sai → 403 kèm lý do.
// Agent PO (token canPlan) vừa đưa mục Discovery "Làm ngay" vào dự án (PATCH … adoptFor): `to: "ai:spec-san-sang"` (from null) không cần
// "DUYỆT SPEC" — server kiểm bot là Agent lên plan, mục nằm trong Epic của đúng dự án, plan đã duyệt / chưa có plan (discovery-queue.ts).
export const POST = agentRoute<{ code: string }>(async ({ session, request, params, autoApproveSpec, canPlan }) => {
  const body = await readJson(request);
  const from = body.from === undefined ? undefined : typeof body.from === "string" ? body.from : null;
  return transitionTask(session, params.code, { to: requireString(body, "to"), from, approvalCommentId: body.approvalCommentId, autoApproveSpec, canPlan });
});
