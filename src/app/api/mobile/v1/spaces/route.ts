import { mobileRoute } from "@/lib/mobile/api";
import { listSpaces } from "@/lib/mobile/spaces";

// GET /api/mobile/v1/spaces[?type=SCRUM] — space người dùng xem được (như Web: thành viên; ADMIN: mọi space), lọc theo loại.
// Tab Spaces (EXC-1466) gọi ?type=SCRUM — trả mọi space có Backlog: Scrum + CRM (OGS-149, vd Clients).
export const dynamic = "force-dynamic";

export const GET = mobileRoute(async ({ request }) => listSpaces(request.nextUrl.searchParams.get("type")));
