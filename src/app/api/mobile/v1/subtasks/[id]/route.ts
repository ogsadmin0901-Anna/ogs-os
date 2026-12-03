import { mobileRoute, readJson } from "@/lib/mobile/api";
import { patchMobileSubtask } from "@/lib/mobile/work-items";

// PATCH /api/mobile/v1/subtasks/<id> { status } — đổi trạng thái việc con (checklist); trả { workItemId } để app tải lại việc cha.
export const dynamic = "force-dynamic";

export const PATCH = mobileRoute<{ id: string }>(async ({ session, request, params }) =>
  patchMobileSubtask(session, params.id, await readJson(request)),
);
