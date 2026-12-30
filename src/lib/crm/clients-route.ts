import "server-only";
import { ActionError } from "@/lib/action-error";
import { ApiV1Error, apiV1Route, type ApiV1Context } from "@/lib/tasks/api-v1";
import { clientApiErrorStatus } from "@/lib/crm/clients-api-model";
import { CLIENT_INFO_MSG } from "@/lib/crm/clients-info-model";
import { clientsViewerKind } from "@/lib/crm/clients-screen-model";
import { FORBIDDEN_BODY } from "@/lib/rbac/forbidden";
import { CLIENT_WORK_MSG } from "@/lib/crm/clients-work-model";

// OGS-169 — khung route /api/v1/clients/*: dùng apiV1Route (phiên web, chặn gọi chéo nguồn, giới hạn tần suất, JSON { data } / { error }),
// đổi lỗi nghiệp vụ (ActionError) sang mã HTTP của API khách (clientApiErrorStatus: 403 / 404 / 409 / 422).
// OGS-356: vai không vào được màn Khách hàng (Nhân sự, người không thuộc nhóm nào — clientsViewerKind "none") → 403 ngay, trước khi đọc gì.

export function clientsRoute<P = Record<string, never>>(handler: (ctx: ApiV1Context<P>) => Promise<unknown>) {
  return apiV1Route<P>(async (ctx) => {
    if (clientsViewerKind(ctx.session.user.workScope) === "none") throw new ApiV1Error(403, FORBIDDEN_BODY.error);
    try {
      return await handler(ctx);
    } catch (err) {
      if (err instanceof ActionError) throw new ApiV1Error(clientsErrorStatus(err.message), err.message);
      throw err;
    }
  });
}

/**
 * Mã HTTP của lỗi nghiệp vụ: như clientApiErrorStatus, thêm câu "chỉ CEO và Quản lý kinh doanh sửa được" (sửa khách / thêm đầu mối — OGS-356)
 * → 403; tab Công việc (OGS-360) — Tài chính chỉ xem → 403, việc ngoài phạm vi → 404. Đặt ở đây (không ở clients-api-model) vì clients-info-model nạp vòng qua clients-create-model → clients-api-model.
 */
export function clientsErrorStatus(message: string): number {
  // OGS-360: tab Công việc — Tài chính chỉ xem / vai không vào được → 403; việc / khách ngoài phạm vi → 404.
  if (message === CLIENT_INFO_MSG.manageDenied || message === CLIENT_WORK_MSG.readOnly || message === CLIENT_WORK_MSG.denied) return 403;
  if (message === CLIENT_WORK_MSG.notInScope) return 404;
  return clientApiErrorStatus(message);
}

/** Kết quả ánh xạ thân yêu cầu có mã lỗi riêng (400 trường lạ / 422 giá trị sai). */
export function mappedClient<T>(result: { input: T } | { status: number; error: string }): T {
  if ("error" in result) throw new ApiV1Error(result.status, result.error);
  return result.input;
}
