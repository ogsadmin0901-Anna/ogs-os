import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { getActiveRouteSession, type AuthSession } from "@/lib/require-auth";
import { mobileBearerToken } from "@/lib/mobile/token-format";
import { forbiddenJson, unauthorizedJson } from "@/lib/rbac/forbidden";
import { isSameOrigin } from "@/lib/tasks/task-api-model";
import { OT_MSG, OtError } from "@/lib/attendance/ot-model";
import { otActorOf, type OtActor } from "@/lib/attendance/ot-server";

// Khung route /api/v1/attendance/ot/* (OGS-195) — cùng cách của /api/v1/attendance/* (OGS-194): nhận PHIÊN WEB (cookie) lẫn token Ogs OS
// App (Bearer qmsm_…); middleware cho qua, route tự trả 401. Quyền kiểm ở ot-server.ts theo vai V6.3 + khoá quyền (thiếu → 403
// { error: "forbidden" }). Lỗi nghiệp vụ → { error: <mã>, message: <câu báo> } với mã 400 / 404 / 409 (403 khi duyệt sai cấp) — màn hình
// hiện nguyên câu message. POST / PATCH bằng cookie: chặn gọi chéo nguồn. Không phản hồi nào có trường tiền.

const REQUESTS_PER_MINUTE = 120;
export const OT_NO_STORE = { "Cache-Control": "no-store" } as const;

export interface OtApiContext<P> {
  session: AuthSession;
  actor: OtActor;
  request: NextRequest;
  params: P;
  now: Date;
}

export function otRoute<P = Record<string, never>>(handler: (ctx: OtApiContext<P>) => Promise<Response>) {
  // Tham số thứ 2 phải đúng kiểu RouteContext của Next ({ params: Promise<P> }, bắt buộc) — kiểu tuỳ chọn làm `next build` báo route
  // [id] sai kiểu (OGS-195 làm hỏng phát hành 23/12).
  return async (request: NextRequest, route: { params: Promise<P> }): Promise<Response> => {
    const bearer = mobileBearerToken(request.headers.get("authorization"));
    if (request.method !== "GET" && !bearer && !isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) {
      return NextResponse.json({ error: "cross_site" }, { status: 403, headers: OT_NO_STORE });
    }
    const session = await getActiveRouteSession(request);
    if (!session) return unauthorizedJson();
    try {
      const { success } = await rateLimit(`ratelimit:api-v1-ot:${session.user.id}`, REQUESTS_PER_MINUTE, 60);
      if (!success) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: OT_NO_STORE });
      const params = ((await route.params) ?? {}) as P;
      return await handler({ session, actor: await otActorOf(session.user.id), request, params, now: new Date() });
    } catch (err) {
      if (err instanceof OtError) {
        if (err.code === "forbidden") return forbiddenJson();
        return NextResponse.json({ error: err.code, message: err.message }, { status: err.status, headers: OT_NO_STORE });
      }
      console.error("[api-v1/attendance/ot]", err instanceof Error ? err.message : "unknown");
      return NextResponse.json({ error: "server_error" }, { status: 500, headers: OT_NO_STORE });
    }
  };
}

export function otJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json({ data }, { status, headers: OT_NO_STORE });
}

/** Thân JSON của yêu cầu; không đọc được → lỗi 400. */
export async function otBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new OtError(400, "ot_invalid", OT_MSG.bodyInvalid);
  }
}
