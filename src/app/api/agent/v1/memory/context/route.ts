import { agentRoute } from "@/lib/agent/api";
import { getMemoryContext } from "@/lib/agent/memory";

// GET /api/agent/v1/memory/context?role=<po|dev|review|uiux|tester|research>&space=KEY&task=KEY-12 (hoặc &project=<id>)
//   Kiến thức bộ chạy agent đưa vào prompt mỗi việc (1 lần gọi) → { pinned, related, searchId, truncated }:
//   - pinned: mục "Luôn đưa" ACTIVE chưa hết hạn của vai (roles rỗng = mọi vai; "pm" = "po"), dùng chung + space, mới cập nhật trước,
//     cộng dồn ≤ 20.000 ký tự — vượt thì bỏ phần cũ hơn, truncated = true.
//   - related: ≤ 8 mục ACTIVE tìm theo tiêu đề + nhãn + đầu mô tả task (dự án: tên + mục tiêu), mỗi mục ≤ 1.500 ký tự, không lặp pinned.
//   Không truyền space → space của task / dự án. Task / dự án phải bot xem được. Mục đưa ra ghi nhật ký tìm + tăng useCount.
//   lib/agent/memory.ts (getMemoryContext) + lib/agent/memory-context.ts (ghép + trần, thuần).
export const GET = agentRoute(async ({ session, request }) => getMemoryContext(session, request.nextUrl.searchParams));
