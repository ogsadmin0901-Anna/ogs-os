import { mobileRoute, readJson } from "@/lib/mobile/api";
import { setMobileSubtaskProgress } from "@/lib/mobile/calendar-tasks";

// POST /api/mobile/v1/subtasks/<id>/progress { percent } → { ok: true } — % nhập tay của việc con (hạn chót trên Lịch).
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ session, request, params }) =>
  setMobileSubtaskProgress(session, params.id, await readJson(request)),
);
