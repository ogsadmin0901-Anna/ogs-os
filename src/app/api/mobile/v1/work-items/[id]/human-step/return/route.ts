import { mobileRoute, readJson } from "@/lib/mobile/api";
import { returnMobileHumanStep } from "@/lib/mobile/review";

// POST /api/mobile/v1/work-items/<id>/human-step/return { step, to: "dev" | "po", note } — Trả lại bước người (returnHumanStep của Web).
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ request, params }) =>
  returnMobileHumanStep(params.id, await readJson(request)),
);
