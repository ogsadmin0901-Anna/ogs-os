import { agentRoute, readJson } from "@/lib/agent/api";
import { saveRoleProfile } from "@/lib/agent/role-profile";

// POST /api/agent/v1/me/profile { role, agentName, promptMd, model, effort?, tools[], browser, limits: { maxTurns, maxBudgetUsd,
//   runTimeoutMin, dailyBudgetUsd? }, knowledgeSource: "os" | "file", runnerVersion? } → { id, reportedAt }
//   Bộ chạy arena-agent báo hồ sơ vai (khung vai trò nguyên văn + cấu hình) lúc khởi động + định kỳ; ghi đè theo (bot, agentName).
//   Chỉ bot (token agent) gọi được; body sai / trường lạ / có thứ giống token, mật khẩu → 400. lib/agent/role-profile.ts.
export const POST = agentRoute(async ({ session, request }) => saveRoleProfile(session, await readJson(request)));
