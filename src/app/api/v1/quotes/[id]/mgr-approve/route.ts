import { quoteStepRoute } from "@/lib/quotes/quote-routes";

// POST /api/v1/quotes/<id>/mgr-approve (OGS-176) — bước duyệt báo giá. Sai trạng thái → 409, không đủ quyền → 403. Luật: src/lib/quotes/quote-model.ts.
export const dynamic = "force-dynamic";

export const POST = quoteStepRoute("mgr-approve");
