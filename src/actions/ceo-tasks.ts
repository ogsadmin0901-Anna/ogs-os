"use server";

import { vnToday } from "@/lib/calendar-time";
import { parseCeoTasksQuery } from "@/lib/ceo/ceo-tasks-model";
import { loadCeoTasksData, requireCeoTasksViewer, type CeoTasksData } from "@/lib/ceo/ceo-tasks-server";

// Tab "Tasks Performance" của Tổng quan CEO (OGS-191) — hàm số liệu cho agent / MCP / client. Kiểm quyền "Xem Tổng quan CEO" ở máy
// chủ TRƯỚC khi đọc gì; không có quyền → ActionError (CEO_DENIED), không trả dữ liệu. Phạm vi số = việc người gọi được xem qua `db`.

/**
 * 4 thẻ, hiệu suất theo người, 3 bảng, 4 thẻ Agent theo bộ lọc { month: "YYYY-MM", year: "YYYY" (cả năm, khi không có month — OGS-240),
 * customer: "" | "internal" | id khách }.
 */
export async function getCeoTasksPerformance(input: unknown): Promise<CeoTasksData> {
  const session = await requireCeoTasksViewer();
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const query = parseCeoTasksQuery({ month: str(raw.month), year: str(raw.year), customer: str(raw.customer) }, vnToday());
  return loadCeoTasksData(session, query, new Date());
}
