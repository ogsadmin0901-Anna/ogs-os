import { agentRoute, readJson } from "@/lib/agent/api";
import { saveAgentTargets } from "@/lib/agent/projects";

// PUT /api/agent/v1/projects/<id>/targets { targets: [{ id?, name, unit, target }] } — Agent lên plan (token canPlan) thay bộ chỉ tiêu của dự án:
// có id = sửa (giữ số thực tế; KHÔNG ghi được actual), không id = thêm, dòng không gửi = xoá (bỏ chỉ tiêu đã có số thực tế / đã gắn Epic → 409). Chỉ khi plan đang lên (dang-len-plan / can-sua);
// cho-duyet / da-duyet / chưa bắt đầu → 409; bot khác → 403; tối đa PROJECT_TARGETS_MAX. Trả { targets }. Luật: lib/agent/plan-scope.ts checkTargetWrite.
export const PUT = agentRoute<{ id: string }>(async ({ session, request, params, canPlan }) => {
  const body = await readJson(request);
  return saveAgentTargets(session, params.id, body.targets, canPlan);
});
