"use server";

import { headers } from "next/headers";
import { ActionError } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { requireCeoViewer } from "@/lib/ceo/ceo-access";
import { ceoCsv, ceoCsvFilename, parseCeoQuery, toRawParams, vnClock, type CeoQuery } from "@/lib/ceo/ceo-overview-model";
import { cardAllRows, cardListPage, loadOverview, resolveFilters, type CeoListPage, type CeoOverview } from "@/lib/ceo/ceo-queries";

// Tổng quan CEO (OGS-36) — endpoint của thẻ, danh sách chung và Xuất CSV. MỌI hàm kiểm quyền "Xem Tổng quan CEO" ở máy chủ
// (requireCeoViewer) TRƯỚC khi đọc gì; không có quyền → ActionError, không trả dữ liệu. Phạm vi số = dữ liệu người gọi được xem.

function readQuery(input: unknown): CeoQuery {
  const q = parseCeoQuery(toRawParams(input), vnToday());
  if (q.error) throw new ActionError(q.error);
  return q;
}

/** 4 thẻ theo kỳ + bộ lọc. */
export async function getCeoOverview(input: unknown): Promise<CeoOverview> {
  const session = await requireCeoViewer();
  const q = readQuery(input);
  return loadOverview(session, await resolveFilters(q), vnToday(), vnClock(new Date()));
}

/** 1 trang danh sách chung của thẻ (`card`). Thẻ "Chưa có" → page null + lý do. */
export async function getCeoList(input: unknown): Promise<{ page: CeoListPage | null; reason: string | null }> {
  const session = await requireCeoViewer();
  const q = readQuery(input);
  if (!q.card) throw new ActionError("Chưa chọn thẻ");
  const { result, page } = await cardListPage(session, q.card, await resolveFilters(q), vnToday(), q.page);
  return { page, reason: result.available ? null : result.reason };
}

/** Xuất CSV toàn bộ danh sách của thẻ — cùng hàm chọn ID với thẻ, nên số dòng = số trên thẻ. */
export async function exportCeoListCsv(input: unknown): Promise<{ filename: string; csv: string; count: number }> {
  const session = await requireCeoViewer();
  const q = readQuery(input);
  if (!q.card) throw new ActionError("Chưa chọn thẻ");
  const { result, rows } = await cardAllRows(session, q.card, await resolveFilters(q), vnToday());
  if (!result.available) throw new ActionError(`Chưa có – ${result.reason}`);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const origin = host && /^[A-Za-z0-9.:-]+$/.test(host) ? `${proto === "http" ? "http" : "https"}://${host}` : "";
  return { filename: ceoCsvFilename(q.card, q), csv: ceoCsv(rows, origin), count: rows.length };
}
