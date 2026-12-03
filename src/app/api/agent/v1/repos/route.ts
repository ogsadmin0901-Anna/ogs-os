import { agentRoute } from "@/lib/agent/api";
import { loadRepoRegistry } from "@/lib/agent/repos";
import { toAgentRepoView, type AgentRepoView } from "@/lib/agent/repo-model";

// GET /api/agent/v1/repos — danh sách repo ĐANG BẬT mà agent được làm (AgentRepoView[]: key, GitHub, loại, mô tả, nhánh gốc, lệnh
// cài / kiểm, tên miền thư viện, cách chạy thử; defaultSpaceKeys luôn [] — repo dùng chung, không mặc định theo space). Bot nào có token cũng đọc được: danh sách không bí mật (lúc
// lưu đã chặn token / mật khẩu — parseRepoInput). ADMIN quản lý ở Users → Agent AI → Repo (src/actions/agent-repos.ts).
export const GET = agentRoute(async (): Promise<AgentRepoView[]> => {
  const { rows } = await loadRepoRegistry();
  return rows.filter((r) => r.active).map(toAgentRepoView);
});
