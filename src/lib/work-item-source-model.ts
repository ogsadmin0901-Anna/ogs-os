// OGS-348: "Nguồn tạo" của việc (dòng cuối chi tiết việc — panel trong space + Việc của tôi). THUẦN — test: work-item-source-model.test.ts.
// Đọc dữ liệu: src/lib/work-item-source.ts. Không có ô "người tạo" riêng → người tạo = người báo cáo lúc tạo (dò lịch sử sửa "Người báo
// cáo" ngược về đầu; chưa từng đổi → người báo cáo hiện tại).

import { CONNECTOR_APP, parseConnectorApp, type ConnectorApp } from "@/lib/mcp/connector-app-model";

/** Field dòng lịch sử ghi lúc tạo việc qua kết nối AI (task_activity) — giá trị: Claude / ChatGPT / Kết nối AI. */
export const CREATED_VIA_FIELD = "createdVia";

/**
 * Ogs OS ghi lịch sử sửa "Người báo cáo" từ ngày đầu (tách từ Arena QMS 03/12/2026, DB mới). Việc tạo trước mốc này không chắc người
 * báo cáo ban đầu → không hiện tên người tạo (spec mục 5.5).
 */
export const REPORTER_HISTORY_SINCE = new Date("2026-12-03T00:00:00+07:00");

/** Dòng lịch sử "thao tác qua Claude" lúc tạo (lib/mcp/tools.ts "Tạo việc" / "Tạo Epic cho dự án …", tools-crm.ts "Tạo deal"). */
export function isConnectorCreateLog(newValue: string | null | undefined): boolean {
  return !!newValue && /^Tạo( |$)/.test(newValue);
}

/**
 * Id người tạo: dòng đổi người báo cáo SỚM NHẤT → người báo cáo cũ của dòng đó (trống → không rõ); chưa từng đổi → người báo cáo hiện tại.
 */
export function creatorIdOf(currentReporterId: string | null, earliestReporterChange: { oldValue: string | null } | null): string | null {
  if (earliestReporterChange) return earliestReporterChange.oldValue || null;
  return currentReporterId;
}

export type CreationSource =
  | { kind: "agent"; name: string }
  /** app null = tạo qua kết nối nhưng không biết ứng dụng → "Kết nối AI". */
  | { kind: "connector"; app: Exclude<ConnectorApp, typeof CONNECTOR_APP.unknown> | null }
  | { kind: "person"; name: string };

export interface CreationSourceInput {
  createdAt: Date;
  /** Người tạo (creatorIdOf) — null = không rõ / tài khoản đã xoá. */
  creator: { name: string; isBot: boolean } | null;
  /** Giá trị dòng "Nguồn tạo" (CREATED_VIA_FIELD), nếu có. */
  createdVia: string | null;
  /** Có dòng "thao tác qua … · Tạo …" (việc cũ tạo qua kết nối trước khi có dòng "Nguồn tạo"). */
  legacyConnectorCreate: boolean;
}

/**
 * Luật spec mục 5 (theo thứ tự): người tạo là bot → tên Agent; tạo qua kết nối biết ứng dụng → Claude / ChatGPT; tạo qua kết nối không
 * biết ứng dụng → "Kết nối AI"; còn lại → tên người tạo; việc tạo trước khi có lịch sử người báo cáo / không rõ người tạo → null (ẩn / "—").
 */
export function resolveCreationSource(input: CreationSourceInput): CreationSource | null {
  const historyKnown = input.createdAt.getTime() >= REPORTER_HISTORY_SINCE.getTime();
  const creator = historyKnown ? input.creator : null;
  if (creator?.isBot) return { kind: "agent", name: creator.name };
  if (input.createdVia !== null) {
    const app = parseConnectorApp(input.createdVia);
    return { kind: "connector", app: app === CONNECTOR_APP.claude || app === CONNECTOR_APP.chatgpt ? app : null };
  }
  if (input.legacyConnectorCreate) return { kind: "connector", app: null };
  return creator ? { kind: "person", name: creator.name } : null;
}

/** Chữ hiện trên màn hình. `aiConnectionLabel` = chữ "Kết nối AI" theo ngôn ngữ người xem. */
export function creationSourceText(source: CreationSource, aiConnectionLabel: string): string {
  if (source.kind === "connector") return source.app ?? aiConnectionLabel;
  return source.name;
}
