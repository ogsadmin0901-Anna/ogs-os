import { otJson, otRoute } from "@/lib/attendance/ot-api";
import { listPendingCorrections } from "@/lib/attendance/attendance-correction-server";

// GET /api/v1/attendance/corrections/pending (OGS-423) — đề nghị chỉnh công đang chờ ĐÚNG người gọi: Chờ Manager của người mình là quản
// lý trực tiếp (theo hồ sơ) + Chờ HR nếu giữ vai Nhân sự / Tài chính & Nhân sự. → { data: { levels, items: CorrectionApi[] } }.
export const dynamic = "force-dynamic";

export const GET = otRoute(async ({ actor }) => otJson(await listPendingCorrections(actor)));
