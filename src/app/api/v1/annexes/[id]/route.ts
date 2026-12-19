import { apiV1Route } from "@/lib/tasks/api-v1";
import { getAnnexFor } from "@/lib/annexes/annex-server";

// GET /api/v1/annexes/<id> (OGS-177) — phụ lục V6.3 (Finance, CEO, Quản trị; người khác → 403). Luật: src/lib/annexes/annex-model.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => getAnnexFor(session, params.id));
