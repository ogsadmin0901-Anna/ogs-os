import { agentRoute } from "@/lib/agent/api";
import { listSummaryWork } from "@/lib/agent/summary-queue";

// Hàng "Tổng kết việc" của Agent PO (docs/superpowers/specs/2026-11-18-corp-memory-design.md § Bổ sung 2026-11-21). Chỉ token canPlan.
// GET /api/agent/v1/memory/summaries?scope=fresh|backfill&limit=5 (≤ 20)
//   → { scope, freshDays: 14, fresh: <số>, backfill: <số>, items: [{ code, finishedAt, title, createdAt, space: { key, name }, project: { name },
//       product, reporter, manager, approvers: [{ name, step: "duyet-code" | "buoc-nguoi", at }], prLinks, merges: [{ repo, mergedAt,
//       releasedAt }], releasedAt, fixVersion: { name, releaseDate } }] }
//   Việc dây chuyền AI đã Xong thật (nhãn ai:xong + DONE), bot xem được, bot này là bot viết (Agent lên plan của dự án → bot canPlan của
//   space có username nhỏ nhất), chưa có mục "Tổng kết" (hoặc mục trước lần Xong mới nhất). fresh = Xong ≤ 14 ngày, backfill = cũ hơn;
//   mới Xong trước. Bot viết bằng POST /memory/notes { task, kind: "summary", … } — ghi lại thì thay mục cũ. Luật: lib/agent/summary-queue*.ts.
export const GET = agentRoute(async ({ session, request, canPlan }) => listSummaryWork(session, canPlan, request.nextUrl.searchParams));
