import { annexStepRoute } from "@/lib/annexes/annex-routes";

// POST /api/v1/annexes/<id>/ceo-approve (OGS-177) — CEO duyệt phụ lục (Chờ CEO duyệt → CEO đã duyệt). Không phải CEO → 403, sai trạng thái → 422.
export const dynamic = "force-dynamic";

export const POST = annexStepRoute("ceo-approve");
