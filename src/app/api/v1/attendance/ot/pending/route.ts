import { otJson, otRoute } from "@/lib/attendance/ot-api";
import { listPendingOt } from "@/lib/attendance/ot-server";

// GET /api/v1/attendance/ot/pending (OGS-195) — phiếu đang chờ ĐÚNG cấp của người gọi: Commercial Manager (phiếu của team mình, Chờ
// Manager duyệt), People (Chờ HR duyệt), CEO (Chờ CEO duyệt). Vai khác → 403. → { data: { level, items: OtRequestApi[] } }.
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor }) => otJson(await listPendingOt(actor)));
