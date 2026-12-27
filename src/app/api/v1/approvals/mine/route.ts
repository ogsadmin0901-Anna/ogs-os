import { apiV1Route } from "@/lib/tasks/api-v1";
import { listMyPendingReviews } from "@/lib/approvals/approval-server";

// GET /api/v1/approvals/mine (OGS-179, OGS-323) — mọi mục đang chờ người gọi duyệt: báo giá, phụ lục, kế hoạch, ngân sách, việc (yêu cầu
// chi không vào hàng chờ) + việc chờ duyệt code mà người gọi là người chịu trách nhiệm duyệt. Trả `{ data: { count, items } }` — count = số
// dòng; mỗi dòng: id "<loại>:<id gốc>", kind, reviewKind ("code_review" | "result_review"), title, code, context, level (Duyệt code: null),
// submittedBy, submittedAt, href, canRequestChanges, prUrl (Duyệt code, có thể null), prLinks. Duyệt kết quả chỉ CEO / Quản trị / Manager;
// người khác chỉ nhận dòng Duyệt code của mình (có thể rỗng); bot → 403. Luật: src/lib/approvals/approval-model.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session }) => listMyPendingReviews(session, { includeCodeReview: true }));
