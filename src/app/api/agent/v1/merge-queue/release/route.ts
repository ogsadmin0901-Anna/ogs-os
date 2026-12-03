import { agentRoute, readJson } from "@/lib/agent/api";
import { releaseMergeLease, mergeLeaseInput } from "@/lib/agent/merge-queue";

// POST /api/agent/v1/merge-queue/release { repos: ["owner/repo"], code: "KEY-12" } → trả lượt gộp các repo CHÍNH việc này đang giữ
// (việc khác đang giữ thì để nguyên) → { released }. Xem ../route.ts.
export const POST = agentRoute(async ({ session, request }) => releaseMergeLease(session, mergeLeaseInput(await readJson(request), false)));
