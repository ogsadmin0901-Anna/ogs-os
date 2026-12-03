import { mobileRoute } from "@/lib/mobile/api";
import { listMyCalendar } from "@/lib/mobile/calendar";

// GET /api/mobile/v1/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD (≤ 42 ngày) — lịch của người đang đăng nhập app (EXC-1467):
// sự kiện, lời mời, hạn chót việc ở mọi space → `{ from, to, items }`. Chỉ đọc; không xem lịch người khác.
export const dynamic = "force-dynamic";

export const GET = mobileRoute(async ({ request }) => listMyCalendar(request.nextUrl.searchParams));
