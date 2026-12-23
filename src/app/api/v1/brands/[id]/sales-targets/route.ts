import { ApiV1Error, apiResult, apiV1Route } from "@/lib/tasks/api-v1";
import { API_MSG } from "@/lib/tasks/task-api-model";
import { brandSalesViewFor, uploadBrandSalesTargetFor } from "@/lib/crm/brand-sales-target-server";
import { TARGET_FILE_MAX_BYTES } from "@/lib/crm/brand-sales-target-model";

// /api/v1/brands/<id>/sales-targets (OGS-213) — Mục tiêu GMV / NMV của Nhãn (tab "Mục tiêu GMV/NMV" của trang Nhãn).
//   GET ?year=YYYY (mặc định năm nay): 12 dòng { month, gmv_target, gmv_actual, gmv_pct, nmv_target, nmv_actual, nmv_pct, updated_by,
//   updated_at } + cumulative { gmv, nmv } (% lũy kế cách A) + target_totals + uploads (mới nhất trước) + years + can_write.
//   POST multipart { year, file (.xlsx ≤ 2 MB) }: file hợp lệ → thay 24 mục tiêu của (Nhãn, năm), thêm 1 dòng lịch sử, trả { ok: true, view }.
//   File sai → 422 { ok: false, issues: [{ code, row, metric, col, value, expected, first_row, message }] } và KHÔNG ghi gì.
// Quyền: xem = CEO / Commercial Manager / Staff mở được khách của Nhãn (OGS-174) — Finance / People → 403; upload = Commercial Manager /
// Staff — CEO / Admin → 403. Luật: src/lib/crm/brand-sales-target-model.ts · máy chủ: brand-sales-target-server.ts.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  brandSalesViewFor(session, params.id, request.nextUrl.searchParams.get("year")),
);

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) => {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > TARGET_FILE_MAX_BYTES + 64 * 1024) throw new ApiV1Error(413, API_MSG.bodyInvalid);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiV1Error(400, API_MSG.bodyInvalid);
  }
  const file = form.get("file");
  const isFile = typeof file === "object" && file !== null && "arrayBuffer" in file;
  const result = await uploadBrandSalesTargetFor(session, params.id, {
    year: form.get("year"),
    fileName: isFile ? (file as File).name : "",
    bytes: isFile ? new Uint8Array(await (file as File).arrayBuffer()) : null,
  });
  return result.ok ? result : apiResult(422, result);
});
