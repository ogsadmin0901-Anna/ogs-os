import { agentRoute, readJson } from "@/lib/agent/api";
import { acquireMergeLease, mergeLeaseInput } from "@/lib/agent/merge-queue";

// Hàng chờ gộp code (lib/agent/merge-queue-model.ts): mỗi repo 1 việc gộp vào nhánh dev tại 1 thời điểm, giữa mọi bot Dev.
// POST   /api/agent/v1/merge-queue { repos: ["owner/repo"], code: "KEY-12", ttlSec? } → giữ / gia hạn lượt gộp (việc phải ở ai:dang-gop)
//        → { held: true, repos, expiresAt } | { held: false, repo, holder: { code, name, expiresAt, secondsLeft } } (việc khác đang gộp).
// POST   /api/agent/v1/merge-queue/release { repos, code } → trả các repo việc này đang giữ → { released } (release/route.ts).
// Lượt gộp có hạn (tối đa 1 giờ / lần gia hạn): bot chết → hết hạn là việc khác gộp được.

export const POST = agentRoute(async ({ session, request }) => acquireMergeLease(session, mergeLeaseInput(await readJson(request), true)));
