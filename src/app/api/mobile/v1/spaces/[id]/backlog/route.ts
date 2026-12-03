import { mobileRoute } from "@/lib/mobile/api";
import { spaceBacklog } from "@/lib/mobile/spaces";

// GET /api/mobile/v1/spaces/<id>/backlog — sprint chưa hoàn thành + Backlog, như tab Backlog trên Web. Không có quyền → 403. EXC-1466.
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ session, params }) => spaceBacklog(session, params.id));
