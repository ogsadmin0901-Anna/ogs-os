import { agentRoute } from "@/lib/agent/api";
import { buildWeek } from "@/lib/agent/week";

// GET /api/agent/v1/week[?for=<username>] — tiến độ tuần như Calendar: "Toàn đội" (từng người: %, so nhịp, Off track / Rủi ro / On track,
// việc, xong, quá hạn) + "Theo sản phẩm" (%, việc, xong, quá hạn, người, giờ xếp lịch, goal sprint). Chỉ đọc; theo quyền người
// gọi (bot, hoặc người vừa nhắn hỏi bot khi có `for` — khi đó "từng người" chỉ gồm người cùng space với bot).
export const GET = agentRoute(async ({ scopeUserId }) => buildWeek({ scopeUserId }), { allowAsker: true });
