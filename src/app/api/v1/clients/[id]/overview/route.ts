import { clientsRoute } from "@/lib/crm/clients-route";
import { getClientOverview } from "@/lib/crm/clients-server";

// OGS-170 — GET /api/v1/clients/:id/overview: số tổng (contract_value, received, outstanding, budget, brand_count, project_count), bảng Nhãn
// hàng (client_name, name, industry, channels, projects) và bảng Dự án (contract_status — HĐ chính mới nhất, contract_value, received,
// outstanding, budget). Gọi đúng loader của trang Overview (src/lib/crm/customer-overview.ts).
//  - Khách ngoài phạm vi xem (Manager / Staff: team khác; People) → 404 như khách không tồn tại.
//  - Không có quyền money.collected.view → không có khoá received, outstanding, budget (bỏ hẳn, không trả 0 / null).
export const dynamic = "force-dynamic";

export const GET = clientsRoute<{ id: string }>(async ({ session, params }) => getClientOverview(session, params.id));
