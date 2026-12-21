import { apiResult, apiV1Route, readJsonBody } from "@/lib/tasks/api-v1";
import { createSpendRequestFor } from "@/lib/budgets/budget-server";

// POST /api/v1/budgets/<id>/spend-requests (OGS-178) — { item, amount } → hệ thống tự ra Được chi / Bị chặn / Vượt hạn mức – trình lại (201,
// mọi kết quả đều ghi 1 dòng). CEO; Manager / Staff khi khách của Nhãn thuộc team mình; ngoài phạm vi, Finance → 403 (không ghi). Số tiền
// không phải số nguyên dương → 400. CEO thấy đủ số; Manager / Staff chỉ id + result. Kho ghi: src/lib/budgets/budget-store.ts.
export const dynamic = "force-dynamic";

export const POST = apiV1Route<{ id: string }>(async ({ session, request, params }) =>
  apiResult(201, await createSpendRequestFor(session, params.id, await readJsonBody(request))),
);
