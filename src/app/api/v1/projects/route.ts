import { apiResult, apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { createProject } from "@/actions/projects";
import { projectCreateInputOf } from "@/lib/projects/project-api-model";
import type { CreateProjectInput } from "@/lib/projects/types";

// POST /api/v1/projects (OGS-177) — tạo dự án không gắn phụ lục / hợp đồng, giữ cách tạo + quyền hiện có (createProject). PRJ theo phụ lục /
// hợp đồng: POST /api/v1/annexes/<id>/issue-project · /api/v1/contracts/<id>/issue-project. Trả 201 { id }.
export const dynamic = "force-dynamic";

export const POST = apiV1Route(async ({ request }) => {
  const input = mapped(projectCreateInputOf(await readJsonBody(request)));
  const created = await createProject(input as unknown as CreateProjectInput);
  return apiResult(201, { id: created.id });
});
