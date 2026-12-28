import { apiResult, apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { createProject } from "@/actions/projects";
import { isClientProjectBody, projectCreateInputOf } from "@/lib/projects/project-api-model";
import { createClientProjectFor } from "@/lib/projects/project-issue-server";
import type { CreateProjectInput } from "@/lib/projects/types";

// POST /api/v1/projects:
//  - Có client_id (OGS-368) → Tạo Project có Client theo luật mới: { client_id, brand_id, name, service_category_id, owner_id, start_date?,
//    end_date?, quote_id, quote_version, email_url } — báo giá CEO đã duyệt đúng phiên bản + link email khách đồng ý. Chỉ CEO / Finance (403).
//    Trả 201 { project, annex_id, appendix_task, attached_tasks }. Thiếu email / sai phiên bản / chưa duyệt → 422; xác nhận đã cấp PRJ → 409.
//  - Không có client_id (OGS-177) → Project nội bộ, giữ cách tạo + quyền hiện có (createProject). Trả 201 { id }.
export const dynamic = "force-dynamic";

export const POST = apiV1Route(async ({ session, request }) => {
  const body = await readJsonBody(request);
  if (isClientProjectBody(body)) return apiResult(201, await createClientProjectFor(session, body));
  const input = mapped(projectCreateInputOf(body));
  const created = await createProject(input as unknown as CreateProjectInput);
  return apiResult(201, { id: created.id });
});
