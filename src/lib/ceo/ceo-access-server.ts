import "server-only";
import type { AuthSession } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { radarAccessAllowed } from "@/lib/ceo/radar-model";

// Luật quyền DUY NHẤT của CEO Command Center (OGS-337, Anna chốt 28/12): cả 7 tab của /ceo = luật CEO Radar (OGS-303) — vai V6.3 CEO
// (isSystemCeoUser: người thật, không phải bot / MCP; Admin không qua) VÀ khoá ceo.radar (quyền "chỉ gán"). Dùng cho trang /ceo, API /
// action riêng của trang (Radar, Quản trị bằng AI, Hiệu suất công việc), menu "Tổng quan CEO" và nút Quay lại.
// KHÔNG dùng cho API dùng chung với trang khác (vd báo cáo OT của trang Chấm công & OT) và /ceo/process-templates — giữ quyền cũ.

/** Người này (theo id) được vào CEO Command Center không — menu / nút Quay lại (không có session đầy đủ). */
export async function canUseCeoRadarUser(userId: string): Promise<boolean> {
  const [systemCeo, hasRadarKey] = await Promise.all([isSystemCeoUser(userId), can(userId, "ceo.radar")]);
  return radarAccessAllowed({ systemCeo, hasRadarKey });
}

/** Người gọi được dùng CEO Command Center / CEO Radar không (chỉ CEO V6.3 có khoá ceo.radar; Admin, bot không bao giờ). */
export async function canUseCeoRadar(session: AuthSession): Promise<boolean> {
  if (session.user.role === "SYSTEM") return false;
  return canUseCeoRadarUser(session.user.id);
}
