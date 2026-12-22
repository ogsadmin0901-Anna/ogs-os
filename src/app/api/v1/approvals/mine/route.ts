import { apiV1Route } from "@/lib/tasks/api-v1";
import { listMyApprovals } from "@/lib/approvals/approval-server";

// GET /api/v1/approvals/mine (OGS-179) — mọi mục đang chờ người gọi duyệt: báo giá, phụ lục, kế hoạch, ngân sách, việc (yêu cầu chi không
// vào hàng chờ). Trả `{ data: { count, items } }` — count = số dòng; mỗi dòng: id "<loại>:<id gốc>", kind, title, code, context, level,
// submittedBy, submittedAt, href, canRequestChanges. Chỉ CEO / Quản trị / Manager; vai khác → 403. Luật: src/lib/approvals/approval-model.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session }) => listMyApprovals(session));
