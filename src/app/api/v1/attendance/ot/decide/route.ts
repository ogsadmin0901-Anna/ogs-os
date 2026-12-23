import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { decideOt } from "@/lib/attendance/ot-server";

// POST /api/v1/attendance/ot/decide (OGS-195) — duyệt / trả sửa nhiều phiếu 1 lần, chạy trong 1 transaction (tất cả hoặc không gì).
// Thân { ids: string[], decision: "approve" | "return", reason?: string }. Trả sửa thiếu lý do → 400. Có phiếu sai cấp → 403; thuộc kỳ
// khoá / đã đổi trạng thái → 409 — message nêu mã các phiếu lỗi, không phiếu nào đổi. Xong → { data: { count, status } }.
export const dynamic = "force-dynamic";

export const POST = otRoute(async ({ actor, request }) => otJson(await decideOt(actor, await otBody(request))));
