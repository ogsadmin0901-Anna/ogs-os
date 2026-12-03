import { handleReleased } from "@/lib/agent/release-route";
import { releaseRepo, repoExists } from "@/lib/agent/release";

// POST /api/ops/released — báo 1 repo vừa lên production (docs/superpowers/specs/2026-11-20-work-stage-release-design.md mục 4.2,
// docs/agent-pipeline/README.md mục "Chờ phát hành"). deploy-prod.sh gọi sau khi build + khởi động lại OK:
//   Authorization: Bearer <OPS_RELEASE_TOKEN>
//   { "repo": "arena-qms", "ref": "<commit>", "releasedAt": "<ISO lúc bắt đầu build>" }
// Công khai (middleware bỏ qua phiên) nhưng BẮT BUỘC token — so hằng thời gian; chưa cấu hình secret → mọi lời gọi 401. Sai token 401,
// body sai / repo lạ 400. Gọi lặp an toàn: lần gộp đã phát hành không bị tính lại, việc đã Done không Done lần 2.

export async function POST(request: Request) {
  const reply = await handleReleased(request.headers.get("authorization"), await request.text(), {
    secret: process.env.OPS_RELEASE_TOKEN,
    repoExists,
    release: ({ repo, ref, releasedAt }) => releaseRepo({ repoKey: repo, ref, releasedAt, source: "deploy", createdById: null }),
    now: () => new Date(),
  });
  return Response.json(reply.body, { status: reply.status });
}
