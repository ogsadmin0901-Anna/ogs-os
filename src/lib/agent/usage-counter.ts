import "server-only";
import { db } from "@/lib/db";
import { dayKeyToDate, vnDayKey } from "@/lib/agent/usage-model";

// Bộ đếm request /api/agent/v1/* theo ngày giờ VN của từng token (agent_api_day) — tab Mức dùng của Users → Agent AI. Tách riêng khỏi
// usage.ts để token.ts (lớp xác thực) không kéo theo api.ts.

/**
 * +1 request cho token trong ngày VN hôm nay (agent_api_day). Gọi 1 lần / request ngay khi token hợp lệ (verifyAgentToken), KHÔNG chờ:
 * lỗi chỉ ghi log, không làm hỏng request.
 */
export function countAgentRequest(tokenId: string, now: Date = new Date()): void {
  const day = dayKeyToDate(vnDayKey(now));
  void db.agentApiDay
    .upsert({
      where: { tokenId_day: { tokenId, day } },
      create: { tokenId, day, requests: 1 },
      update: { requests: { increment: 1 } },
      select: { requests: true },
    })
    .catch((err: unknown) => console.error("[agent-usage] đếm request lỗi", err));
}
