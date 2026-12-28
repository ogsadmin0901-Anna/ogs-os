import "server-only";
import { ActionError } from "@/lib/action-error";
import { ApiV1Error, apiV1Route, type ApiV1Context } from "@/lib/tasks/api-v1";
import { clientApiErrorStatus } from "@/lib/crm/clients-api-model";
import { clientsViewerKind } from "@/lib/crm/clients-screen-model";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";

// OGS-169 — khung route /api/v1/clients/*: dùng apiV1Route (phiên web, chặn gọi chéo nguồn, giới hạn tần suất, JSON { data } / { error }),
// đổi lỗi nghiệp vụ (ActionError) sang mã HTTP của API khách (clientApiErrorStatus: 403 / 404 / 409 / 422).
// OGS-356: vai không vào được màn Khách hàng (Nhân sự, người không thuộc nhóm nào — clientsViewerKind "none") → 403 ngay, trước khi đọc gì.

export function clientsRoute<P = Record<string, never>>(handler: (ctx: ApiV1Context<P>) => Promise<unknown>) {
  return apiV1Route<P>(async (ctx) => {
    if (clientsViewerKind(ctx.session.user.workScope) === "none") throw new ApiV1Error(403, FORBIDDEN_BODY.error);
    try {
      return await handler(ctx);
    } catch (err) {
      if (err instanceof ActionError) throw new ApiV1Error(clientApiErrorStatus(err.message), err.message);
      throw err;
    }
  });
}

/** Kết quả ánh xạ thân yêu cầu có mã lỗi riêng (400 trường lạ / 422 giá trị sai). */
export function mappedClient<T>(result: { input: T } | { status: number; error: string }): T {
  if ("error" in result) throw new ApiV1Error(result.status, result.error);
  return result.input;
}
