"use server";

import { vnToday } from "@/lib/calendar-time";
import { ceoPeriodRange, resolveCeoPeriod } from "@/lib/ceo/ceo-period-model";
import { loadCeoTasksData, requireCeoTasksViewer, type CeoTasksData } from "@/lib/ceo/ceo-tasks-server";

// Tab "Hiệu suất công việc" của Tổng quan CEO (OGS-191 → OGS-342) — hàm số liệu cho agent / MCP / client. Kiểm quyền "Xem Tổng quan CEO"
// ở máy chủ TRƯỚC khi đọc gì; không có quyền → ActionError (CEO_DENIED), không trả dữ liệu. Phạm vi số = việc người gọi được xem qua `db`.

/**
 * KPI, Delivery / bảng theo PIC · Khách · Dự án, Điểm nghẽn, 4 thẻ Agent của kỳ { ky: "2026" | "2026-q2" | "2026-03" | "2026-ytd" } (bộ
 * chọn kỳ chung — OGS-342; thiếu / lạ → năm hiện tại).
 */
export async function getCeoTasksPerformance(input: unknown): Promise<CeoTasksData> {
  const session = await requireCeoTasksViewer();
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const ky = typeof raw.ky === "string" ? raw.ky : undefined;
  const range = ceoPeriodRange(resolveCeoPeriod(ky, null, vnToday()));
  return loadCeoTasksData(session, { from: range.from, to: range.to }, new Date());
}
