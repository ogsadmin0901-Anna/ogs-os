import { mobileRoute } from "@/lib/mobile/api";
import { getMobileCalendarTask } from "@/lib/mobile/calendar-tasks";

// GET /api/mobile/v1/calendar/tasks/<item|subtask>/<id> — chi tiết việc (hạn chót) trên Lịch. Không xem được → 404.
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ kind: string; id: string }>(async ({ session, params }) =>
  getMobileCalendarTask(session, params.kind, params.id),
);
