// Logic thuần của giao diện Tab 2 «CEO Radar» dựng theo mockup (OGS-363). Chỉ đem số đã có của RadarDashboard / RadarTodo ra hiển thị —
// không có luật tính mới (banner «Cần tăng trưởng» = Target kỳ − Doanh thu ghi nhận, phép trừ trên 2 số sẵn có).

import type { RadarCell } from "@/lib/ceo/radar-dashboard-model";
import type { RadarTodo, RadarTodoAlertInput, RadarTodoApprovalInput } from "@/lib/ceo/radar-todo-model";

/** Banner «Business pulse»: còn thiếu bao nhiêu để đạt Target kỳ. */
export type RadarGrowth = { kind: "need"; amount: number } | { kind: "reached" } | { kind: "noData" } | { kind: "error" };

export function radarGrowth(target: number | null, actual: RadarCell): RadarGrowth {
  if (actual.kind === "error") return { kind: "error" };
  if (target === null || !Number.isFinite(target) || target <= 0 || actual.kind === "missing") return { kind: "noData" };
  const need = Math.round(target - actual.value);
  return need > 0 ? { kind: "need", amount: need } : { kind: "reached" };
}

/** Độ dài thanh tiến độ (%), kẹp 0–100; không có số → null (thanh để trống, không vẽ 0%). */
export function progressWidth(pct: number | null | undefined): number | null {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  return Math.min(100, Math.max(0, pct));
}

/** % một phần trên tổng (thanh .track, tỉ lệ Tier); tổng ≤ 0 → null. */
export function sharePct(part: number, whole: number | null): number | null {
  if (whole === null || !Number.isFinite(whole) || whole <= 0 || !Number.isFinite(part)) return null;
  return (part / whole) * 100;
}

/** Chiều cao cột (0–1) so với cột cao nhất; không có số / số ≤ 0 → 0 (cột để trống, không vẽ). */
export function barRatio(value: number | null, max: number): number {
  if (value === null || !Number.isFinite(value) || value <= 0 || !(max > 0)) return 0;
  return Math.min(1, value / max);
}

/** 1 dòng «Việc cần CEO xử lý» (.risk): chấm đỏ = nguy cơ (cảnh báo mức Cao), chấm vàng = cần theo dõi. */
export type RadarRiskRow =
  | { source: "alert"; key: string; danger: boolean; item: Omit<RadarTodoAlertInput, "seen"> }
  | { source: "approval"; key: string; danger: false; item: RadarTodoApprovalInput };

/** Thứ tự: cảnh báo mức Cao → chờ CEO duyệt → cảnh báo còn lại (trong mỗi nhóm giữ thứ tự của radar-todo-model). */
export function radarRiskRows(todo: RadarTodo): RadarRiskRow[] {
  const alerts = todo.alerts?.items ?? [];
  const alertRow = (a: Omit<RadarTodoAlertInput, "seen">): RadarRiskRow => ({ source: "alert", key: `alert:${a.key}`, danger: a.severity === "HIGH", item: a });
  return [
    ...alerts.filter((a) => a.severity === "HIGH").map(alertRow),
    ...(todo.approvals?.items ?? []).map((a): RadarRiskRow => ({ source: "approval", key: `approval:${a.id}`, danger: false, item: a })),
    ...alerts.filter((a) => a.severity !== "HIGH").map(alertRow),
  ];
}
