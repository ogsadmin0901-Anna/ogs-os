import "server-only";
import { db } from "@/lib/db";
import { blockedDetail, controlFlagsOf, DEFAULT_CONTROL, type AgentControlFlags } from "@/lib/agent/control-model";

// Cờ Dừng / Chỉ đọc của bot (OGS-83 · Data Hub → Agent Control) — đọc ở route agent (lib/agent/api.ts, tasks.ts, /pending, /inbox).
// Luật: control-model.ts. Đọc lỗi (bảng chưa tạo, DB chập chờn) → coi như cờ tắt: KHÔNG được làm hỏng bot đang chạy thật.

export async function loadAgentControl(botUserId: string): Promise<AgentControlFlags> {
  try {
    const row = await db.agentControlProfile.findUnique({ where: { botUserId }, select: { stopped: true, readOnly: true } });
    return controlFlagsOf(row);
  } catch (err) {
    console.error("[agent-control] không đọc được cờ — coi như tắt", err);
    return DEFAULT_CONTROL;
  }
}

/** Bot đã dừng (không nhận việc mới)? */
export async function isAgentStopped(botUserId: string): Promise<boolean> {
  return (await loadAgentControl(botUserId)).stopped;
}

/** Ghi log "đã chặn" khi bot Chỉ đọc gọi lệnh ghi. Lỗi ghi log không đổi kết quả (vẫn chặn). */
export async function logWriteBlocked(botUserId: string, method: string, path: string): Promise<void> {
  try {
    await db.agentControlLog.create({
      data: { botUserId, action: "WRITE_BLOCKED", actorId: null, detail: blockedDetail(method, path) },
    });
  } catch (err) {
    console.error("[agent-control] không ghi được log chặn ghi", err);
  }
}
