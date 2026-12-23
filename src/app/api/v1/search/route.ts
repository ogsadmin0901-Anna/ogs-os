import { ApiV1Error, apiV1Route } from "@/lib/tasks/api-v1";
import { searchCore } from "@/lib/search/search-core";
import { SEARCH_FETCH_LIMIT } from "@/lib/search/global-search-model";
import { parseSearchType, SEARCH_API_MSG, toSearchApiResponse } from "@/lib/search/search-core-model";

// GET /api/v1/search?q=&type=all|client|deal|project|task (OGS-181) — tìm khách, deal, dự án, việc; gõ không dấu vẫn ra kết quả có dấu.
// Đăng nhập bằng phiên Web (cookie — như /api/v1/clients). Kết quả và số đếm chỉ gồm thứ người gọi được xem; việc Riêng tư chỉ người
// tạo thấy. Mỗi nhóm tối đa 20 dòng + total; q dưới 2 ký tự → các nhóm rỗng; type lạ → 422. Lõi: src/lib/search/search-core.ts.
export const dynamic = "force-dynamic";

export const GET = apiV1Route(async ({ session, request }) => {
  const params = request.nextUrl.searchParams;
  const parsed = parseSearchType(params.get("type"));
  if (!parsed) throw new ApiV1Error(422, SEARCH_API_MSG.badType);
  const { groups } = await searchCore(session, params.get("q") ?? "", { groups: parsed.groups, limit: SEARCH_FETCH_LIMIT });
  return toSearchApiResponse(parsed.groups, groups);
});
