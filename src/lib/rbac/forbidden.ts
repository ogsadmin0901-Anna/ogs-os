import "server-only";
import { headers } from "next/headers";
import { forbidden } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { getActiveRouteSession, requireAuth, type AuthSession } from "@/lib/require-auth";
import { getUserGrants } from "@/lib/rbac/can";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { hasPermission } from "@/lib/rbac/permission-model";
import { parseV63Role, parseV63Roles, type V63Role } from "@/lib/rbac/v63-model";
import { v63GateAllows, v63RouteGate, type V63GateContext } from "@/lib/app-shell/v63-nav-model";
import { PATHNAME_HEADER } from "@/lib/app-shell/request-path";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { canViewGoalsUser } from "@/lib/goal-access";
import { canViewProductsUser } from "@/lib/products-access";

// Lớp kiểm quyền dùng chung cho TRANG và API (OGS-166) — đặt cạnh require.ts (guard của server action).
//  - Trang / layout: thiếu quyền → forbidden() của Next (experimental.authInterrupts ở next.config.ts) → màn Không có quyền
//    (src/app/forbidden.tsx khi chặn ở layout dashboard = HTTP 403; src/app/(dashboard)/forbidden.tsx khi chặn ở trang con lúc chuyển trang
//    trong app). Màn chỉ có câu chung — không tên / mã bản ghi, tiêu đề tab là tên app.
//  - API: 401 { error: "unauthorized" } / 403 { error: "forbidden" } — không kèm dữ liệu, không tên bản ghi (spec mục 9).
//  - Link tới bản ghi không tồn tại và link ngoài quyền trả CÙNG màn Không có quyền (không lộ bản ghi nào có thật).

const noStore = { "Cache-Control": "no-store" } as const;

export const FORBIDDEN_BODY = { error: "forbidden" } as const;
export const UNAUTHORIZED_BODY = { error: "unauthorized" } as const;

export function forbiddenJson(): NextResponse {
  return NextResponse.json(FORBIDDEN_BODY, { status: 403, headers: noStore });
}

export function unauthorizedJson(): NextResponse {
  return NextResponse.json(UNAUTHORIZED_BODY, { status: 401, headers: noStore });
}

/** Có ÍT NHẤT 1 quyền trong danh sách (Admin qua bypass, trừ quyền "chỉ gán"). */
export async function hasAnyPermission(userId: string, perms: readonly PermissionKey[]): Promise<boolean> {
  const grants = await getUserGrants(userId);
  return perms.some((p) => hasPermission(grants, p));
}

/**
 * Trang / layout: cần ÍT NHẤT 1 quyền — thiếu thì màn Không có quyền (forbidden()). Chưa đăng nhập → ActionError như requireAuth
 * (layout dashboard đã đưa về /login trước đó).
 */
export async function requirePermissionOrForbidden(...perms: PermissionKey[]): Promise<AuthSession> {
  const session = await requireAuth();
  if (await hasAnyPermission(session.user.id, perms)) return session;
  forbidden();
}

/**
 * API route: session khi có ÍT NHẤT 1 quyền; ngược lại Response 401 / 403 JSON để trả thẳng. Truyền `request` để nhận cả token Ogs OS
 * App (Bearer) ở route middleware cho qua.
 *   const r = await requireApiPermission(request, "clients.view"); if (r instanceof Response) return r;
 */
export async function requireApiPermission(request: Request | undefined, ...perms: PermissionKey[]): Promise<AuthSession | NextResponse> {
  const session = await getActiveRouteSession(request);
  if (!session) return unauthorizedJson();
  if (!(await hasAnyPermission(session.user.id, perms))) return forbiddenJson();
  return session;
}

/**
 * Mọi vai trò V6.3 người này đang giữ ([] = người dùng cũ / bot) — OGS-329: hợp quyền mọi vai. Dùng ẩn tab theo vai và chặn link trực
 * tiếp (OGS-214) qua v63HasRole.
 */
export async function v63RolesOf(userId: string): Promise<V63Role[]> {
  return parseV63Roles((await getUserGrants(userId)).v63Roles ?? []);
}

/** Người này có vai trò V6.3 không (bot không bao giờ có). */
export async function isV63User(userId: string): Promise<boolean> {
  return parseV63Role((await getUserGrants(userId)).v63Role) !== null;
}

/**
 * Chặn link trực tiếp theo đường dẫn (luật v63RouteGate): gọi ở layout dashboard (tải trang đầu → HTTP 403) và layout của từng khu
 * (chuyển trang trong app — layout dashboard không chạy lại). Đường dẫn đọc từ header middleware gắn; không có header → bỏ qua (trang
 * tự kiểm như cũ). Người dùng cũ chỉ bị chặn ở trang mới của V6.3 (trang tạm); trang có sẵn giữ cách chặn cũ (AC7).
 */
export async function enforceRouteGate(userId: string, pathname?: string | null): Promise<void> {
  const path = pathname ?? (await headers()).get(PATHNAME_HEADER);
  if (!path) return;
  if (!(await routeGateAllows(userId, path))) forbidden();
}

/**
 * Luật chặn theo đường dẫn (v63RouteGate) có cho người này mở `path` không — dùng chung cho enforceRouteGate và nút Quay lại (OGS-241:
 * mở thẳng link mà không vào được trang cha → về trang cấp trên gần nhất được vào).
 */
export async function routeGateAllows(userId: string, path: string): Promise<boolean> {
  const gate = v63RouteGate(path);
  if (!gate) return true;
  // OGS-257: Cài đặt công ty (/data-hub, /module-map) — chỉ CEO V6.3, áp cho MỌI người (Admin, người dùng cũ, quyền riêng đều chặn).
  if (gate.kind === "ceo") return v63GateAllows(gate, { isV63: false, has: () => false, isCeo: await isSystemCeoUser(userId) });
  // OGS-267: Goals — chỉ CEO có goals.view, áp cho MỌI người (Admin không có vai CEO, người dùng cũ đều chặn).
  if (gate.kind === "goals") return v63GateAllows(gate, { isV63: false, has: () => false, goalsViewer: await canViewGoalsUser(userId) });
  // OGS-267 bổ sung: Products (/products) — chỉ CEO có products.view, áp cho MỌI người.
  if (gate.kind === "products") return v63GateAllows(gate, { isV63: false, has: () => false, productsViewer: await canViewProductsUser(userId) });
  const grants = await getUserGrants(userId);
  const isV63 = parseV63Role(grants.v63Role) !== null;
  if (!isV63 && !(gate.kind === "perm" && gate.scope === "all")) return true;
  const ctx: V63GateContext = { isV63, has: (p) => hasPermission(grants, p) };
  if (gate.kind === "employee" && isId(gate.employeeId)) {
    const employee = await db.employee.findUnique({ where: { id: gate.employeeId }, select: { userId: true } });
    ctx.selfEmployee = employee?.userId === userId;
  }
  if (gate.kind === "space") {
    ctx.spaceType = isId(gate.spaceId)
      ? ((await db.space.findUnique({ where: { id: gate.spaceId }, select: { type: true } }))?.type ?? null)
      : null;
  }
  return v63GateAllows(gate, ctx);
}

/** Layout của 1 khu (finance, data-hub, hr…): chặn theo đường dẫn với người đang đăng nhập. */
export async function enforceAreaGate(): Promise<void> {
  const session = await requireAuth().catch(() => null);
  if (session) await enforceRouteGate(session.user.id);
}
