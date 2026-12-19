import { annexStepRoute } from "@/lib/annexes/annex-routes";

// POST /api/v1/annexes/<id>/submit (OGS-177) — Finance trình CEO (Nháp → Chờ CEO duyệt; cần số, khách, nhãn, file final). Sai trạng thái → 422.
export const dynamic = "force-dynamic";

export const POST = annexStepRoute("submit");
