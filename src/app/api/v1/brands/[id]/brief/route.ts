import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { brandBriefFor, saveBrandBriefFor } from "@/lib/crm/brand-brief-server";

// /api/v1/brands/<id>/brief (OGS-199) — Brief đề xuất của 1 Nhãn (tab Brief đề xuất, W41).
//   GET: brief (null = chưa có) + trạng thái + ô bắt buộc còn trống / 15 + danh mục Dịch vụ (KHÔNG có giá) + can_edit, can_discount,
//   can_draft (OGS-200: thấy khối Bản DRAFT — dữ liệu DRAFT ở API riêng /api/v1/brands/<id>/proposal-draft, KHÔNG kèm ở đây).
//   PUT { fields?, channels?, competitors?, theme?, services? }: khoá thiếu → giữ phần cũ; kiểm từng ô (zod), tính lại trạng thái. Lưu được
//   khi còn thiếu ô bắt buộc. Sai dữ liệu → 400 (vd 9 dòng đối thủ, 5 kênh tự đặt, màu sai #RRGGBB).
// Quyền: CEO / Commercial Manager / Commercial Staff (isCommercialScope) mở được khách của Nhãn; chỉ Finance / chỉ People → 403. Staff gửi
// discount_pct → 403. Luật: src/lib/crm/brand-brief-model.ts · máy chủ: brand-brief-server.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route<{ id: string }>(async ({ session, params }) => brandBriefFor(session, params.id));

export const PUT = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  saveBrandBriefFor(session, params.id, await readJsonBody(request)),
);
