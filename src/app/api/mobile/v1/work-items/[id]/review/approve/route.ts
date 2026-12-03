import { mobileRoute } from "@/lib/mobile/api";
import { approveMobileCode } from "@/lib/mobile/review";

// POST /api/mobile/v1/work-items/<id>/review/approve — Duyệt code (approveCode của Web), trả MobileReviewPayload mới.
export const dynamic = "force-dynamic";

export const POST = mobileRoute<{ id: string }>(async ({ params }) => approveMobileCode(params.id));
