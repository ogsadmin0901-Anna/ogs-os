import { mobileRoute } from "@/lib/mobile/api";
import { getMobileReview } from "@/lib/mobile/review";

// GET /api/mobile/v1/work-items/<id>/review — { status, codeReview | null, humanStep | null } (khối Duyệt code + bước người).
export const dynamic = "force-dynamic";

export const GET = mobileRoute<{ id: string }>(async ({ params }) => getMobileReview(params.id));
