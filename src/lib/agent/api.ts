import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { rateLimit } from "@/lib/rate-limit";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { runAsAgent } from "@/lib/agent/context";
import { verifyAgentToken } from "@/lib/agent/token";
import { resolveAsker, type Asker } from "@/lib/agent/asker";
import { loadAgentControl, logWriteBlocked } from "@/lib/agent/control";
import { agentWriteGate, type AgentControlFlags } from "@/lib/agent/control-model";

// Khung chung cho route `/api/agent/v1/*` (PM-AI / DEV-AI đọc & ghi task). Xác thực token Bearer riêng của bot (middleware đã mở
// đường /api/agent/v1/), giới hạn tần suất, bọc trong runAsAgent để dùng lại server action có sẵn, trả JSON { data } / { error }.
// Bot là 1 User thường → mọi kiểm quyền space / task như người thật (docs/AUTHZ.md). Tạo / sửa / xoá task chỉ dành cho bot vai trò
// ADMIN (trợ lý của sếp — lib/agent/task-write.ts); bot dây chuyền PM-AI / DEV-AI không xoá được gì.

/** Lượt gọi / phút / token. Vòng lặp của 2 AI thường vài lượt mỗi phút. */
const REQUESTS_PER_MINUTE = 120;
const BODY_MAX_BYTES = 1_000_000;

export class AgentApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "AgentApiError";
  }
}

export interface AgentContext<P> {
  session: AuthSession;
  request: NextRequest;
  params: P;
  /** Tên token (để ghi vào log / bình luận nếu cần). */
  tokenName: string;
  /** Token này được tự chốt spec (xem AgentToken.autoApproveSpec). */
  autoApproveSpec: boolean;
  /** Token được lên plan cho dự án bot lên plan (xem AgentToken.canPlan). */
  canPlan: boolean;
  /** Có `?for=<username>` (route bật allowAsker): người đang nhắn hỏi bot — `session` là của NGƯỜI ĐÓ. */
  asker: Asker | null;
  /** Khi chạy thay người hỏi: id bot — số liệu còn phải nằm trong các space của bot. undefined khi bot tự gọi. */
  scopeUserId?: string;
  /** Cờ Dừng / Chỉ đọc của bot gọi (Data Hub → Agent Control, OGS-83) lúc nhận request. Chưa có hồ sơ = cả 2 tắt. */
  control: AgentControlFlags;
}

type RouteContext<P> = { params: Promise<P> };

export interface AgentRouteOptions {
  /**
   * Route CHỈ ĐỌC nhận `?for=<username>`: chạy với quyền của người vừa nhắn hỏi bot (resolveAsker) — người hỏi chỉ thấy số liệu họ
   * được xem trên OS. Không bật cho route ghi (bình luận, đổi trạng thái, nhắn tin).
   */
  allowAsker?: boolean;
  /**
   * Route GHI nhưng không đổi dữ liệu nghiệp vụ (bộ chạy báo trạng thái / mức dùng / đang gõ) — vẫn chạy khi bot bật Chỉ đọc (OGS-83).
   * Route ghi khác bị chặn 403 + log "đã chặn" (control-model.ts agentWriteGate).
   */
  controlExempt?: boolean;
}

export function agentRoute<P = Record<string, never>>(handler: (ctx: AgentContext<P>) => Promise<unknown>, opts: AgentRouteOptions = {}) {
  return async (request: NextRequest, routeContext: RouteContext<P>): Promise<NextResponse> => {
    try {
      const verified = await verifyAgentToken(request.headers.get("authorization"));
      if (!verified) throw new AgentApiError(401, "Token không hợp lệ, đã thu hồi hoặc hết hạn");
      const { success } = await rateLimit(`ratelimit:agent:${verified.tokenId}`, REQUESTS_PER_MINUTE, 60);
      if (!success) throw new AgentApiError(429, "Gọi quá nhiều — thử lại sau ít giây");
      // Chỉ đọc (OGS-83): chặn lệnh ghi của đúng bot này, ghi log "đã chặn". Cờ tắt / chưa có hồ sơ → cho qua như cũ.
      const control = await loadAgentControl(verified.userId);
      const gate = agentWriteGate(control, request.method, { exempt: opts.controlExempt });
      if (!gate.ok) {
        await logWriteBlocked(verified.userId, request.method, request.nextUrl.pathname);
        throw new AgentApiError(gate.status, gate.message);
      }
      const params = await routeContext.params;
      const hasFor = request.nextUrl.searchParams.has("for");
      const forUsername = request.nextUrl.searchParams.get("for")?.trim();
      if (hasFor && !opts.allowAsker) throw new AgentApiError(400, "Route này không nhận tham số for");
      // `for=` rỗng KHÔNG được rơi về quyền của bot.
      if (hasFor && !forUsername) throw new AgentApiError(400, "Tham số for trống");
      // `channel=<id>`: người hỏi trong KÊNH NHÓM bot là thành viên (hộp thư nhóm); không có thì là chat riêng với bot.
      const channelId = request.nextUrl.searchParams.get("channel")?.trim() || undefined;
      const asker = forUsername ? await resolveAsker(verified.userId, forUsername, channelId) : null;
      if (forUsername && !asker) throw new AgentApiError(403, `"${forUsername}" không phải người vừa nhắn hỏi bot`);
      const data = await runAsAgent(asker?.id ?? verified.userId, async () => {
        const session = await requireAuth();
        return handler({
          session,
          request,
          params,
          tokenName: verified.name,
          autoApproveSpec: verified.autoApproveSpec,
          canPlan: verified.canPlan,
          asker,
          ...(asker && { scopeUserId: verified.userId }),
          control,
        });
      });
      return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      if (err instanceof AgentApiError) return NextResponse.json({ error: err.message }, { status: err.status });
      // Lỗi nghiệp vụ (thiếu quyền, không tìm thấy, dữ liệu sai…) → 400 kèm câu tiếng Việt; lỗi lạ → 500 không lộ chi tiết.
      if (err instanceof ActionError) return NextResponse.json({ error: actionErrorMessage(err, err.message) }, { status: 400 });
      console.error("[agent-api]", err);
      return NextResponse.json({ error: "Lỗi máy chủ" }, { status: 500 });
    }
  };
}

/** Đọc body JSON (giới hạn kích thước). */
export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) throw new AgentApiError(413, "Nội dung quá lớn");
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // rơi xuống lỗi chung bên dưới
  }
  throw new AgentApiError(400, "Body phải là JSON object");
}

export function requireString(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (typeof value !== "string" || value.trim() === "") throw new AgentApiError(400, `Thiếu trường "${field}"`);
  return value;
}
