import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ActionError } from "@/lib/action-error";
import { apiStatusOf } from "@/lib/users/users-api-model";

// Khung chung cho API quản lý tài khoản (OGS-168): /api/users…, /api/reassign-queue. Đăng nhập theo cách API Web hiện có — cookie phiên
// (middleware trả 401 khi chưa đăng nhập); route gọi lại server action ở src/actions/users.ts nên quyền giống hệt màn /users:
// thiếu quyền → 403, không thấy → 404, trùng / đã xử lý → 409, dữ liệu sai → 400. Trả JSON `{ data }` / `{ error }`.

const NO_STORE = { "Cache-Control": "no-store" } as const;
const BODY_MAX_BYTES = 20_000;
const BAD_BODY = "Dữ liệu gửi lên không hợp lệ";

type RouteContext<P> = { params: Promise<P> };

export function usersApiRoute<P = Record<string, never>>(
  handler: (request: NextRequest, params: P) => Promise<unknown>,
  successStatus = 200,
) {
  return async (request: NextRequest, context: RouteContext<P>): Promise<NextResponse> => {
    try {
      const data = await handler(request, await context.params);
      return NextResponse.json({ data: data ?? null }, { status: successStatus, headers: NO_STORE });
    } catch (err) {
      if (err instanceof ActionError) {
        return NextResponse.json({ error: err.message }, { status: apiStatusOf(err.message), headers: NO_STORE });
      }
      console.error("[users-api]", err);
      return NextResponse.json({ error: "Lỗi máy chủ, vui lòng thử lại" }, { status: 500, headers: NO_STORE });
    }
  };
}

/** Body JSON object (rỗng → {}); sai dạng / quá lớn → ActionError 400. */
export async function readJsonBody(request: NextRequest): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) throw new ActionError(BAD_BODY);
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // rơi xuống lỗi chung bên dưới
  }
  throw new ActionError(BAD_BODY);
}
