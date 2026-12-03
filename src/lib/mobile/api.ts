import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { rateLimit } from "@/lib/rate-limit";
import { getActiveRouteSession, requireAuth, type AuthSession } from "@/lib/require-auth";
import { runAsMobileUser } from "@/lib/mobile/context";
import { mobileBearerToken } from "@/lib/mobile/token-format";
import { MOBILE_ERROR, mobileErrorStatus } from "@/lib/mobile/errors";
import { MobileApiError } from "@/lib/mobile/api-error";

export { MobileApiError };

// Khung chung cho route `/api/mobile/v1/*` (Ogs OS App — EXC-1436). Middleware mở đường /api/mobile/v1/ (không cookie); route tự
// xác thực token app (`Authorization: Bearer qmsm_…`, src/lib/mobile/token-format.ts), đọc lại user từ DB (bị khoá / xoá → 401),
// giới hạn tần suất, bọc trong runAsMobileUser để GỌI LẠI server action có sẵn (src/actions/chat.ts…) với đúng kiểm quyền như Web.
// Trả JSON `{ data }` / `{ error, code }`. 401 = app phải quay về màn đăng nhập. Hợp đồng: docs/MOBILE-API.md.

/** Lượt gọi / phút / người dùng. */
const REQUESTS_PER_MINUTE = 300;
const BODY_MAX_BYTES = 200_000;

export interface MobileContext<P> {
  session: AuthSession;
  request: NextRequest;
  params: P;
}

type RouteContext<P> = { params: Promise<P> };

const noStore = { "Cache-Control": "no-store" } as const;

export function mobileError(err: unknown): NextResponse {
  if (err instanceof MobileApiError) {
    return NextResponse.json({ error: err.message, ...(err.code && { code: err.code }), ...(err.fields && { fields: err.fields }) }, { status: err.status, headers: noStore });
  }
  // Lỗi nghiệp vụ (thiếu quyền, không tìm thấy, dữ liệu sai…) → câu tiếng Việt; lỗi lạ → 500 không lộ chi tiết.
  if (err instanceof ActionError) {
    const message = actionErrorMessage(err, err.message);
    const { status, text } = mobileErrorStatus(message);
    return NextResponse.json({ error: text }, { status, headers: noStore });
  }
  console.error("[mobile-api]", err);
  return NextResponse.json({ error: "Lỗi máy chủ, vui lòng thử lại" }, { status: 500, headers: noStore });
}

export function mobileRoute<P = Record<string, never>>(handler: (ctx: MobileContext<P>) => Promise<unknown>) {
  return async (request: NextRequest, routeContext: RouteContext<P>): Promise<NextResponse> => {
    try {
      if (!mobileBearerToken(request.headers.get("authorization"))) {
        throw new MobileApiError(401, MOBILE_ERROR.SESSION_ENDED, "session_ended");
      }
      const verified = await getActiveRouteSession(request);
      if (!verified) throw new MobileApiError(401, MOBILE_ERROR.SESSION_ENDED, "session_ended");
      const { success } = await rateLimit(`ratelimit:mobile:${verified.user.id}`, REQUESTS_PER_MINUTE, 60);
      if (!success) throw new MobileApiError(429, "Thao tác quá nhanh — thử lại sau ít giây");
      const params = await routeContext.params;
      const data = await runAsMobileUser(verified.user.id, async () => {
        const session = await requireAuth();
        return handler({ session, request, params });
      });
      return NextResponse.json({ data: data ?? null }, { headers: noStore });
    } catch (err) {
      return mobileError(err);
    }
  };
}

/** Đọc body JSON object (giới hạn kích thước). */
export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) throw new MobileApiError(413, "Nội dung quá lớn");
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // rơi xuống lỗi chung bên dưới
  }
  throw new MobileApiError(400, "Dữ liệu gửi lên không hợp lệ");
}
