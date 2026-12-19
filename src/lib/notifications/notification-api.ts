import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { getActiveRouteSession, type AuthSession } from "@/lib/require-auth";
import { isSameOrigin, NOTIFICATION_API_MSG } from "@/lib/notifications/notification-model";

// Khung route /api/v1/notifications* và /api/v1/notification-settings (OGS-180) — cùng cách xác thực với /api/v1/tasks (OGS-171):
// đăng nhập bằng PHIÊN WEB (cookie; middleware chặn 401 khi chưa đăng nhập; ở đây đọc lại user từ DB: bị khoá / xoá → 401), chặn gọi
// chéo nguồn cho POST / PATCH, giới hạn tần suất, trả JSON `{ data }` / `{ error }`. Lỗi lạ → 500 không lộ chi tiết.

const REQUESTS_PER_MINUTE = 120;
const BODY_MAX_BYTES = 100_000;
const noStore = { "Cache-Control": "no-store" } as const;

export class NotificationApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface NotificationApiContext<P> {
  session: AuthSession;
  request: NextRequest;
  params: P;
}

export function notificationApiRoute<P = Record<string, never>>(handler: (ctx: NotificationApiContext<P>) => Promise<unknown>) {
  return async (request: NextRequest, routeContext: { params: Promise<P> }): Promise<NextResponse> => {
    try {
      if (request.method !== "GET" && !isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) {
        throw new NotificationApiError(403, NOTIFICATION_API_MSG.crossSite);
      }
      const session = await getActiveRouteSession();
      if (!session) throw new NotificationApiError(401, NOTIFICATION_API_MSG.unauthorized);
      const { success } = await rateLimit(`ratelimit:api-v1:${session.user.id}`, REQUESTS_PER_MINUTE, 60);
      if (!success) throw new NotificationApiError(429, NOTIFICATION_API_MSG.rateLimited);
      const data = await handler({ session, request, params: await routeContext.params });
      return NextResponse.json({ data: data ?? null }, { headers: noStore });
    } catch (err) {
      if (err instanceof NotificationApiError) return NextResponse.json({ error: err.message }, { status: err.status, headers: noStore });
      console.error("[api-v1/notifications]", err);
      return NextResponse.json({ error: NOTIFICATION_API_MSG.serverError }, { status: 500, headers: noStore });
    }
  };
}

/** Thân JSON dạng object (trống → {}). Sai JSON / không phải object → 400. */
export async function readJsonObject(request: NextRequest): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) throw new NotificationApiError(413, NOTIFICATION_API_MSG.bodyInvalid);
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // rơi xuống lỗi chung
  }
  throw new NotificationApiError(400, NOTIFICATION_API_MSG.bodyInvalid);
}
