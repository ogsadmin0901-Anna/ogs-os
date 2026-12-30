import type { ApprovalKind } from "@/lib/approvals/approval-model";
import { severityRank, type CeoAlertSeverity, type CeoAlertType } from "@/lib/ceo/ceo-alerts-model";

// Phần «Việc cần CEO xử lý» của tab 2 «CEO Radar» (OGS-339) — luật THUẦN. Test: radar-dashboard-model.test.ts.
// Không có nguồn mới: gom 2 nguồn CEO đang dùng —
//  - Danh sách «Chờ tôi duyệt» (loadCeoApprovals): mỗi dòng mở đúng màn gốc (href của dòng); «Xem tất cả» mở Hộp xử lý › Chờ duyệt.
//  - Cảnh báo của tab «Quản trị bằng AI» (loadCeoAlertsView) CHƯA xem; bỏ loại «Chờ duyệt quá hạn» (APPROVAL_WAIT) vì đã nằm trong hộp
//    Chờ CEO duyệt — không đếm 2 lần. Xếp mức cao trước.
// Mỗi nhóm hiện tối đa RADAR_TODO_LIMIT dòng, kèm tổng số + link «Xem tất cả».

export const RADAR_TODO_LIMIT = 5;

export interface RadarTodoApprovalInput {
  id: string;
  kind: ApprovalKind;
  title: string;
  code: string | null;
  href: string | null;
}

export interface RadarTodoAlertInput {
  key: string;
  type: CeoAlertType;
  severity: CeoAlertSeverity;
  seen: boolean;
  title: string;
  href: string;
}

export interface RadarTodo {
  /** null = người xem chưa có hàng chờ duyệt (chưa có nguồn). */
  approvals: { count: number; items: RadarTodoApprovalInput[] } | null;
  /** null = không tính được cảnh báo (chỉ khối này báo lỗi). */
  alerts: { count: number; items: Omit<RadarTodoAlertInput, "seen">[] } | null;
  /** Không có việc nào (2 nguồn đều đọc được và đều rỗng) → «Không có việc cần xử lý». */
  empty: boolean;
}

export function buildRadarTodo(input: {
  approvals: { count: number; items: readonly RadarTodoApprovalInput[] } | null;
  alerts: readonly RadarTodoAlertInput[] | null;
}): RadarTodo {
  const approvals = input.approvals
    ? {
        count: input.approvals.items.length,
        items: input.approvals.items.slice(0, RADAR_TODO_LIMIT).map(({ id, kind, title, code, href }) => ({ id, kind, title, code, href })),
      }
    : null;
  const open = input.alerts
    ? input.alerts.filter((a) => !a.seen && a.type !== "APPROVAL_WAIT").sort((a, b) => severityRank(b.severity) - severityRank(a.severity))
    : null;
  const alerts = open
    ? { count: open.length, items: open.slice(0, RADAR_TODO_LIMIT).map(({ key, type, severity, title, href }) => ({ key, type, severity, title, href })) }
    : null;
  return { approvals, alerts, empty: (approvals?.count ?? 0) === 0 && alerts !== null && alerts.count === 0 };
}
