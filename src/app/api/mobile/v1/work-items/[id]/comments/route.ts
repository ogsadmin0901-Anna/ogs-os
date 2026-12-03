import { mobileRoute, readJson } from "@/lib/mobile/api";
import { addMobileWorkItemComment, listMobileWorkItemComments } from "@/lib/mobile/work-items";

// GET / POST /api/mobile/v1/work-items/<id>/comments — bình luận cũ → mới; POST { content } (chữ thường, máy chủ escape).
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ session, params }) => listMobileWorkItemComments(session, params.id));

export const POST = mobileRoute<{ id: string }>(async ({ session, request, params }) =>
  addMobileWorkItemComment(session, params.id, await readJson(request)),
);
