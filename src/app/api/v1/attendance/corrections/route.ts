import { otBody, otJson, otRoute } from "@/lib/attendance/ot-api";
import { listMyCorrections, submitCorrection } from "@/lib/attendance/attendance-correction-server";

// /api/v1/attendance/corrections (OGS-423) — đề nghị chỉnh công của CHÍNH người gọi (mọi nhân viên có hồ sơ + tài khoản).
//  GET  → { data: { items: CorrectionApi[] } } mới nhất trước.
//  POST { work_date: "YYYY-MM-DD" (ngày đã qua), check_in: "HH:MM", check_out: "HH:MM", reason, evidence: string[] (1–5 key file từ
//       /api/upload-attendance-evidence) } → 201 { data: CorrectionApi } ở Chờ Manager duyệt. Sai dữ liệu / thiếu file → 400; chưa có
//       quản lý trực tiếp hợp lệ, trùng phiếu đang chờ cùng ngày, kỳ đã khoá → 409 { error, message }.
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor }) => otJson({ items: await listMyCorrections(actor) }));

export const POST = otRoute(async ({ actor, request, now }) => otJson(await submitCorrection(actor, await otBody(request), now), 201));
