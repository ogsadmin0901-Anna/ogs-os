import { apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { saveBrandSalesActualsFor } from "@/lib/crm/brand-sales-target-server";

// PUT /api/v1/brands/<id>/sales-actuals (OGS-213) — lưu số thực tế GMV / NMV từng tháng của Nhãn (nút Lưu của bảng 12 tháng).
//   Thân: { year, rows: [{ month: 1–12, gmv_actual: số | null, nmv_actual: số | null }] } — số nguyên ≥ 0 (nhận cả chữ "1.500.000"); null /
//   "" = xoá số (tháng đó không tính vào lũy kế). Chỉ tháng có số đổi mới ghi người sửa / lúc sửa. Trả lại bảng như GET sales-targets.
//   Sai dữ liệu / năm ngoài năm trước – năm sau → 400.
// Quyền: Commercial Manager / Staff mở được khách của Nhãn; CEO / Admin / Finance / People → 403. Cho lưu cả khi chưa có mục tiêu.
export const dynamic = "force-dynamic";

export const PUT = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  saveBrandSalesActualsFor(session, params.id, await readJsonBody(request)),
);
