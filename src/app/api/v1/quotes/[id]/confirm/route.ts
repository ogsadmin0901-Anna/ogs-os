import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { confirmQuoteFor } from "@/lib/quotes/quote-server";

// POST /api/v1/quotes/<id>/confirm (OGS-176) — lưu xác nhận của khách. Thân: { confirmed_version, confirmed_at ("YYYY-MM-DD" hoặc ISO),
// confirmer_name, evidence_url }. Chỉ CEO / Quản lý của nhóm khách (403).
//   201: lưu lần đầu — báo giá → Khách xác nhận, sinh 1 việc Soạn phụ lục, thử chuyển khách sang Active (`warning` nêu còn thiếu gì).
//   200: đã có xác nhận (lần 2 trở đi, kể cả gọi song song) — trả lại xác nhận đã có, không sinh thêm việc.
//   422: sai phiên bản / báo giá chưa gửi / đã bị thay thế — không ghi gì ngoài lịch sử của khách.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  const r = await confirmQuoteFor(session, params.id, await readJsonBody(request));
  const data = {
    quote: r.quote,
    confirmation: r.quote.confirmation,
    appendix_task: r.appendixTask,
    customer_active: r.customerActive,
    warning: r.warning,
    replayed: !r.created,
  };
  return apiResult(r.created ? 201 : 200, data);
});
