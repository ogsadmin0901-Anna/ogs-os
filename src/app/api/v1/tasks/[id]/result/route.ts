import { apiV1Route, mapped, readJsonBody } from "@/lib/tasks/api-v1";
import { resultInput } from "@/lib/tasks/task-api-model";
import { saveTaskResult } from "@/actions/task-review";

// POST /api/v1/tasks/<id>/result {text?, links?} (OGS-172) — lưu kết quả: ít nhất 1 trong chữ / link. Link thêm vào "Link kết quả", chữ +
// link ghi thành bình luận "Kết quả" (cách lưu của OGS-153). Chỉ người làm / người phụ trách / người có quyền sửa việc.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ request, params }) => {
  const input = mapped(resultInput(await readJsonBody(request)));
  const saved = await saveTaskResult({
    workItemId: params.id,
    text: (input.text as string | null) ?? null,
    links: (input.links as string[] | null) ?? null,
  });
  return { id: saved.id, result_links: saved.resultLinks };
});
