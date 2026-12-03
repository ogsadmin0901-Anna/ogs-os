import { mobileRoute, readJson } from "@/lib/mobile/api";
import { setMobileCalendarTaskStatus } from "@/lib/mobile/calendar-tasks";

// POST /api/mobile/v1/calendar/tasks/<kind>/<id>/status { status, view?: { kind, id } } → chi tiết của view ?? task.
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ kind: string; id: string }>(async ({ session, request, params }) =>
  setMobileCalendarTaskStatus(session, params.kind, params.id, await readJson(request)),
);
