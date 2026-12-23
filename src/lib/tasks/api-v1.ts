import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { rateLimit } from "@/lib/rate-limit";
import { getActiveRouteSession, type AuthSession } from "@/lib/require-auth";
import { API_MSG, isSameOrigin, taskApiErrorStatus } from "@/lib/tasks/task-api-model";

// Khung chung cho route /api/v1/* (OGS-171): đăng nhập bằng PHIÊN WEB (cookie — middleware đã chặn 401 khi chưa đăng nhập; ở đây đọc lại
// user từ DB: bị khoá / xoá → 401), chặn gọi chéo nguồn (Origin khác host) cho POST / PATCH, giới hạn tần suất, trả JSON `{ data }` /
// `{ error }`. Lỗi nghiệp vụ (ActionError) → mã theo câu lỗi (taskApiErrorStatus); lỗi lạ → 500 không lộ chi tiết.

const REQUESTS_PER_MINUTE = 120;
const BODY_MAX_BYTES = 2_000_000;
const noStore = { "Cache-Control": "no-store" } as const;

export class ApiV1Error extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ApiV1Context<P> {
  session: AuthSession;
  request: NextRequest;
  params: P;
}

/** Kết quả handler: dữ liệu (200) hoặc { status, data, headers }. */
export interface ApiV1Result {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
}

export const apiResult = (status: number, data: unknown, headers?: Record<string, string>): ApiV1Result => ({ status, data, headers });

const isResult = (v: unknown): v is ApiV1Result =>
  !!v && typeof v === "object" && "status" in v && "data" in v && typeof (v as { status: unknown }).status === "number";

function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiV1Error) return NextResponse.json({ error: err.message }, { status: err.status, headers: noStore });
  if (err instanceof ActionError) {
    const message = actionErrorMessage(err, err.message);
    // Lỗi có mã HTTP riêng (vd QuoteError của Báo giá — OGS-176: 409 sai trạng thái, 422 sai phiên bản) → dùng mã đó.
    const own = (err as { httpStatus?: unknown }).httpStatus;
    const status = typeof own === "number" && own >= 400 && own < 600 ? own : taskApiErrorStatus(err.message);
    // Dữ liệu kèm câu lỗi (vd BriefError của OGS-200: `{ missing: [mã ô…] }` khi Soạn còn thiếu ô bắt buộc) — gộp vào JSON, không đè `error`.
    const details = (err as { details?: unknown }).details;
    const extra = details && typeof details === "object" && !Array.isArray(details) ? details : {};
    return NextResponse.json({ ...extra, error: message }, { status, headers: noStore });
  }
  console.error("[api-v1]", err);
  return NextResponse.json({ error: API_MSG.serverError }, { status: 500, headers: noStore });
}

export function apiV1Route<P = Record<string, never>>(handler: (ctx: ApiV1Context<P>) => Promise<unknown>) {
  return async (request: NextRequest, routeContext: { params: Promise<P> }): Promise<NextResponse> => {
    try {
      if (request.method !== "GET" && !isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) {
        throw new ApiV1Error(403, API_MSG.crossSite);
      }
      const session = await getActiveRouteSession();
      if (!session) throw new ApiV1Error(401, API_MSG.unauthorized);
      const { success } = await rateLimit(`ratelimit:api-v1:${session.user.id}`, REQUESTS_PER_MINUTE, 60);
      if (!success) throw new ApiV1Error(429, API_MSG.rateLimited);
      const out = await handler({ session, request, params: await routeContext.params });
      if (isResult(out)) return NextResponse.json({ data: out.data ?? null }, { status: out.status, headers: { ...noStore, ...out.headers } });
      return NextResponse.json({ data: out ?? null }, { headers: noStore });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Đọc thân JSON (object), giới hạn kích thước. */
export async function readJsonBody(request: NextRequest): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) throw new ApiV1Error(413, API_MSG.bodyInvalid);
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // rơi xuống lỗi chung
  }
  throw new ApiV1Error(400, API_MSG.bodyInvalid);
}

/** Kết quả ánh xạ thân yêu cầu: lỗi trường lạ → 400. */
export function mapped(result: { input: Record<string, unknown> } | { error: string }): Record<string, unknown> {
  if ("error" in result) throw new ApiV1Error(400, result.error);
  return result.input;
}
