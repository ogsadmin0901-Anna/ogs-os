import { agentRoute } from "@/lib/agent/api";
import { getMemory, rejectBotEdit } from "@/lib/agent/memory";

// GET /api/agent/v1/memory/<id>?searchId=… — chi tiết 1 memory đang dùng (ACTIVE, chưa hết hạn: nội dung đầy đủ + ảnh / tệp link R2).
//   searchId (từ lần tìm) ghi lại mục này đã được dùng — để đo tìm kiếm có trúng không.
// PATCH /api/agent/v1/memory/<id> → 403 với MỌI bot (kể cả bot vai trò ADMIN): bot không sửa / duyệt / lưu trữ — muốn đổi thì
//   POST /memory { …, supersedes: <id> } thành bản nháp; người duyệt trên Users → Agent AI → Training. lib/agent/memory.ts
export const GET = agentRoute<{ id: string }>(async ({ session, request, params }) =>
  getMemory(session, params.id, request.nextUrl.searchParams.get("searchId")),
);

export const PATCH = agentRoute<{ id: string }>(async () => rejectBotEdit());
