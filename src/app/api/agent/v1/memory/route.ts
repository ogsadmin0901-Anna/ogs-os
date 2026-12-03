import { agentRoute, readJson } from "@/lib/agent/api";
import { createMemory, searchMemory } from "@/lib/agent/memory";

// Bộ nhớ Agent (EXC-905 / 906) — lib/agent/memory.ts. Mọi request ở đây là bot (token agent), kể cả bot vai trò ADMIN.
//
// GET /api/agent/v1/memory?q=&space=KEY&repo=&role=&kind=&tag=&task=KEY-12&limit=10&forTask=KEY-12
//   Tìm memory đang dùng (ACTIVE, chưa hết hạn) bot xem được: lọc trước, rồi full-text (bỏ dấu) — khớp đủ từ trước, thiếu thì bổ sung
//   mục khớp một số từ. Không có q → mới sửa nhất theo bộ lọc. Trả { searchId, count, items: [{ id, title, summary, kind, tags, … }] }.
// POST /api/agent/v1/memory { space, repo?, roles?, kind?, title, summary?, content, tags?, task?, supersedes?, expiresInDays?,
//   files?: [{ url, caption? }] } — bot đề xuất 1 mục (một ý một mục): LUÔN thành DRAFT (status gửi lên bị bỏ qua), `space` bắt buộc
//   (không ghi mục dùng chung → 403). supersedes = bản thay thế, mục cũ vẫn dùng tới khi người duyệt. Cùng tiêu đề cùng phạm vi → 409.
export const GET = agentRoute(async ({ session, request }) => searchMemory(session, request.nextUrl.searchParams));

export const POST = agentRoute(async ({ session, request }) => createMemory(session, await readJson(request)));
