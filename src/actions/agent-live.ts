"use server";

import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { isLiveBot, loadAgentRecent, loadLiveBoard } from "@/lib/agent/live-board";
import type { AgentOutcomeView, LiveBoardData } from "@/lib/agent/live-types";

// Màn "Agent đang làm gì" (/agents/live — docs/superpowers/specs/2026-11-17-agent-live-board-design.md). Ai đăng nhập cũng xem được
// (chỉ đọc). Làn agent thấy hết; việc chỉ hiện việc người xem đọc được. Nạp dữ liệu: lib/agent/live-board.ts.

export async function getLiveBoard(): Promise<LiveBoardData> {
  const session = await requireAuth();
  return loadLiveBoard(session);
}

/** 10 kết quả gần nhất của 1 bot (panel khi bấm làn). */
export async function getAgentRecent(botId: unknown): Promise<AgentOutcomeView[]> {
  const session = await requireAuth();
  if (!isId(botId) || !(await isLiveBot(botId))) throw new ActionError("Không tìm thấy agent");
  return loadAgentRecent(session, botId);
}
