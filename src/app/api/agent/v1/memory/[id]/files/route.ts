import { agentRoute } from "@/lib/agent/api";
import { rejectBotEdit } from "@/lib/agent/memory";

// POST /api/agent/v1/memory/<id>/files → 403 với MỌI bot (kể cả bot vai trò ADMIN): bot không gắn ảnh / tệp vào memory. Ảnh minh hoạ do
// người tải lên ở Users → Agent AI → Training; bot muốn kèm ảnh thì đưa link R2 công khai vào `files` khi tạo bản nháp (POST /memory).
// lib/agent/memory.ts
export const POST = agentRoute<{ id: string }>(async () => rejectBotEdit());
