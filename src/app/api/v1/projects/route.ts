import { apiResult, apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { createProject } from "@/actions/projects";
import { isClientProjectBody, projectCreateInputOf } from "@/lib/projects/project-api-model";
import { createClientProjectFor } from "@/lib/projects/project-issue-server";
import type { CreateProjectInput } from "@/lib/projects/types";

// POST /api/v1/projects:
//  - Có client_id (OGS-368) → Tạo Project có Client theo luật mới: { client_id, brand_id, name, service_category_id, owner_id? (trống = người
//    gọi), start_date, end_date, quote_id, quote_version, email_url? (trống = link đã ghi ở xác nhận báo giá), working_link?, note? } — báo giá
//    CEO đã duyệt đúng phiên bản + link email khách đồng ý. Chỉ CEO / Finance (403). Trả 201 { project, annex_id, appendix_task, attached_tasks,
//    already_issued: false }. Thiếu email / ngày, sai phiên bản, báo giá Đã thay thế / chưa duyệt → 422. Xác nhận đã cấp PRJ → 200 { project
//    = PRJ cũ, already_issued: true, message: "Xác nhận này đã cấp PRJ…" } (không tạo PRJ thứ 2).
//  - Không có client_id (OGS-177) → Project nội bộ, giữ cách tạo + quyền hiện có (createProject). Trả 201 { id }.
export const dynamic = "force-dynamic";

export const POST = apiV1Route(async ({ session, request }) => {
  const body = await readJsonBody(request);
  if (isClientProjectBody(body)) {
    const created = await createClientProjectFor(session, body);
    return apiResult(created.already_issued ? 200 : 201, created);
  }
  const input = mapped(projectCreateInputOf(body));
  const created = await createProject(input as unknown as CreateProjectInput);
  return apiResult(201, { id: created.id });
});
