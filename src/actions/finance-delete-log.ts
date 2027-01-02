"use server";

import { requireAuth } from "@/lib/require-auth";
import { parseFinDeleteLogFilters } from "@/lib/finance/fin-delete-log-model";
import { loadFinDeleteLog, type FinDeleteLogPage } from "@/lib/finance/fin-delete-log-server";

// OGS-438 — đọc Nhật ký xoá chứng từ Tài chính (trang /finance/deleted-log). CHỈ CEO V6.3 người thật: loadFinDeleteLog kiểm isCeoCaller + cột
// v63_role TRƯỚC khi đọc — vai khác gọi thẳng action nhận lỗi, không nhận dòng nào. Không mở cho API / MCP (os-actions-model.ts chặn
// module finance-*). Chỉ đọc: không có action sửa / xoá nhật ký.

/** 1 trang nhật ký (mới nhất trước), lọc theo khoảng ngày / loại chứng từ / người xoá. */
export async function listFinDeleteLog(input: unknown): Promise<FinDeleteLogPage> {
  const session = await requireAuth();
  const filters = parseFinDeleteLogFilters(typeof input === "object" && input !== null ? (input as Record<string, unknown>) : null);
  return loadFinDeleteLog(session, filters);
}
