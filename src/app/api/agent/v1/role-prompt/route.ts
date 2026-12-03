import { AgentApiError, agentRoute } from "@/lib/agent/api";
import { AGENT_ROLES } from "@/lib/agent/memory-model";
import { activeRolePrompt } from "@/lib/agent/role-prompt";
import { parsePromptRole, promptApiPayload } from "@/lib/agent/role-prompt-model";

// GET /api/agent/v1/role-prompt?role=<vai> — file vai trò người sửa trên OS (Users → Agent AI → Khung vai trò) đang dùng cho vai:
// { data: { version, contentMd } }, hoặc { data: null } = chưa sửa / đã "Về bản gốc" → bộ chạy dùng prompts/<vai>.md trong repo. Chỉ đọc;
// bot không sửa được file vai trò (chỉ người, qua actions/agent-role-prompts.ts). `version` = id phiên bản — đổi là có bản mới.
export const GET = agentRoute(async ({ request }) => {
  const role = parsePromptRole(request.nextUrl.searchParams.get("role"));
  if (!role) throw new AgentApiError(400, `role phải là một trong: ${AGENT_ROLES.join(", ")}`);
  return promptApiPayload(await activeRolePrompt(role));
});
