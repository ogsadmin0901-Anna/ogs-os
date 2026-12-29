// Tab 7 «Quản trị bằng AI» (OGS-344) — luật THUẦN của phần Agent: trạng thái 3 mức, gộp lượt chạy theo tài khoản bot, Success Rate, Cost,
// cảnh báo về agent (tính khi mở tab, không lưu) và chọn tối đa 5 cảnh báo mức cao nhất cho khung Risk alerts. Test: ceo-ai-model.test.ts.
//  - Mỗi dòng bảng / cặp cột biểu đồ = 1 tài khoản bot (gộp mọi bản chạy dev-1, dev-2…) — spec v2 mục 12.
//  - Không có số giả: chưa có nguồn → null (màn ghi «Chưa có dữ liệu»), không đổi thành 0.
//  - Time saved / ROI: chưa có nguồn số → màn luôn ghi «Chưa có dữ liệu» (không tính ở đây).

import { laneState } from "@/lib/agent/live-model";
import { severityRank, type CeoAlertSeverity } from "@/lib/ceo/ceo-alerts-model";

export const CEO_AGENT_STATUSES = ["active", "idle", "error"] as const;
export type CeoAgentStatus = (typeof CEO_AGENT_STATUSES)[number];

/** Lý do một bot bị coi là Error: bản chạy báo lỗi, hoặc quá 5 phút không báo (mất kết nối). */
export type CeoAgentErrorReason = "error" | "offline";

/** Số lượt chạy của 1 bot trong kỳ, theo kết quả (đọc từ AgentUsageRun groupBy userId + ok). */
export interface CeoAgentRunGroup {
  userId: string;
  ok: boolean;
  /** Số lượt. */
  runs: number;
  /** Số lượt có ghi chi phí (costUsd khác null). */
  costRuns: number;
  /** Tổng costUsd (lượt thiếu chi phí không cộng). */
  costUsd: number;
}

export interface CeoAgentLane {
  userId: string;
  state: string;
  updatedAt: Date | string;
}

export interface CeoAgentBot {
  id: string;
  name: string;
  /** Tài khoản bị khoá → không chạy được → Idle. */
  locked: boolean;
  /** Cờ Dừng ở Agent Control → Idle. */
  stopped: boolean;
}

export interface CeoAgentFacts {
  bots: readonly CeoAgentBot[];
  runs: readonly CeoAgentRunGroup[];
  lanes: readonly CeoAgentLane[];
  /** Số việc / việc con giao bot đang chờ người duyệt — tại lúc xem, không theo kỳ (waitingByBot). */
  waiting: ReadonlyMap<string, number>;
}

export interface CeoAgentRow {
  id: string;
  name: string;
  status: CeoAgentStatus;
  /** Chỉ có khi status = error. */
  errorReason: CeoAgentErrorReason | null;
  /** Số bản chạy đang lỗi / mất kết nối (status = error). */
  errorLanes: number;
  success: number;
  failed: number;
  review: number;
  /** null = kỳ không có lượt chạy, hoặc mọi lượt đều thiếu chi phí → «Chưa có dữ liệu». */
  costUsd: number | null;
  /** Số lượt trong kỳ chưa có chi phí. */
  missingCost: number;
  /** Agent Control (Data Hub) của bot. */
  href: string;
}

export interface CeoAgentKpis {
  total: number;
  active: number;
  idle: number;
  error: number;
  success: number;
  failed: number;
  /** % (0–100, làm tròn 1 số lẻ); null = kỳ không có lượt chạy. */
  successRate: number | null;
  review: number;
  /** Tổng costUsd trong kỳ; null = chưa có lượt nào có chi phí. */
  costUsd: number | null;
  missingCost: number;
}

export interface CeoAgentsView {
  rows: CeoAgentRow[];
  kpis: CeoAgentKpis;
  /** Cặp cột biểu đồ: chỉ bot có lượt chạy trong kỳ. */
  chart: { id: string; name: string; success: number; failed: number }[];
}

/** Biểu đồ «Agent throughput»: 2 cột mỗi bot — màu đúng mockup (Thành công #3b795e · Lỗi #c36f5d). */
export type ThroughputSeries = "success" | "failed";
export const THROUGHPUT_COLORS: Readonly<Record<ThroughputSeries, string>> = { success: "#3b795e", failed: "#c36f5d" };

/** Trang Agent Control của 1 bot (Data Hub → Điều khiển Agent). */
export const agentControlHref = (botId: string): string => `/data-hub?tab=agents&bot=${encodeURIComponent(botId)}`;

/** Khoảng [gte, lt) theo giờ VN của 2 ngày "YYYY-MM-DD" (gồm 2 đầu). to < from (kỳ chưa tới) → null = không có lượt nào. */
export function vnRangeInstants(range: { from: string; to: string }): { gte: Date; lt: Date } | null {
  const gte = new Date(`${range.from}T00:00:00.000+07:00`);
  const lt = new Date(new Date(`${range.to}T00:00:00.000+07:00`).getTime() + 86_400_000);
  if (Number.isNaN(gte.getTime()) || Number.isNaN(lt.getTime()) || lt.getTime() <= gte.getTime()) return null;
  return { gte, lt };
}

/**
 * Trạng thái 3 mức của 1 bot (spec v2 mục 12). Thứ tự: bị khoá / đã bấm Dừng → Idle; có bản chạy báo lỗi hoặc quá 5 phút không báo
 * → Error; có bản chạy đang làm → Active; còn lại (nghỉ, tạm nghỉ, chờ máy, chưa báo lần nào) → Idle.
 */
export function agentStatusOf(
  bot: Pick<CeoAgentBot, "locked" | "stopped">,
  lanes: readonly Pick<CeoAgentLane, "state" | "updatedAt">[],
  now: Date,
): { status: CeoAgentStatus; reason: CeoAgentErrorReason | null; errorLanes: number } {
  if (bot.locked || bot.stopped) return { status: "idle", reason: null, errorLanes: 0 };
  const states = lanes.map((l) => laneState(l, now));
  const errors = states.filter((s) => s === "error").length;
  const offline = states.filter((s) => s === "offline").length;
  if (errors + offline > 0) return { status: "error", reason: errors > 0 ? "error" : "offline", errorLanes: errors + offline };
  if (states.includes("working")) return { status: "active", reason: null, errorLanes: 0 };
  return { status: "idle", reason: null, errorLanes: 0 };
}

/** % làm tròn 1 số lẻ; mẫu 0 → null. */
export function successRateOf(success: number, failed: number): number | null {
  const total = success + failed;
  return total > 0 ? Math.round((success / total) * 1000) / 10 : null;
}

export function buildCeoAgentsView(facts: CeoAgentFacts, now: Date): CeoAgentsView {
  const runsOf = new Map<string, { success: number; failed: number; costRuns: number; costUsd: number }>();
  for (const g of facts.runs) {
    const cur = runsOf.get(g.userId) ?? { success: 0, failed: 0, costRuns: 0, costUsd: 0 };
    if (g.ok) cur.success += g.runs;
    else cur.failed += g.runs;
    cur.costRuns += g.costRuns;
    cur.costUsd += g.costUsd;
    runsOf.set(g.userId, cur);
  }
  const lanesOf = new Map<string, CeoAgentLane[]>();
  for (const l of facts.lanes) lanesOf.set(l.userId, [...(lanesOf.get(l.userId) ?? []), l]);

  const rows = facts.bots.map((b): CeoAgentRow => {
    const r = runsOf.get(b.id) ?? { success: 0, failed: 0, costRuns: 0, costUsd: 0 };
    const st = agentStatusOf(b, lanesOf.get(b.id) ?? [], now);
    const runs = r.success + r.failed;
    return {
      id: b.id,
      name: b.name,
      status: st.status,
      errorReason: st.reason,
      errorLanes: st.errorLanes,
      success: r.success,
      failed: r.failed,
      review: facts.waiting.get(b.id) ?? 0,
      costUsd: r.costRuns > 0 ? roundUsd(r.costUsd) : null,
      missingCost: Math.max(0, runs - r.costRuns),
      href: agentControlHref(b.id),
    };
  });

  const sum = (pick: (r: CeoAgentRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  const success = sum((r) => r.success);
  const failed = sum((r) => r.failed);
  const priced = rows.filter((r) => r.costUsd !== null);
  return {
    rows,
    kpis: {
      total: rows.length,
      active: rows.filter((r) => r.status === "active").length,
      idle: rows.filter((r) => r.status === "idle").length,
      error: rows.filter((r) => r.status === "error").length,
      success,
      failed,
      successRate: successRateOf(success, failed),
      review: sum((r) => r.review),
      costUsd: priced.length ? roundUsd(priced.reduce((n, r) => n + (r.costUsd ?? 0), 0)) : null,
      missingCost: sum((r) => r.missingCost),
    },
    chart: rows.filter((r) => r.success + r.failed > 0).map((r) => ({ id: r.id, name: r.name, success: r.success, failed: r.failed })),
  };
}

const roundUsd = (v: number) => Math.round(v * 100) / 100;

// ---------- Cảnh báo về agent (tính khi mở tab, không lưu — spec v2 Q4) ----------

export type CeoAgentAlert =
  | { key: string; kind: "agentError"; severity: CeoAlertSeverity; botId: string; name: string; reason: CeoAgentErrorReason; lanes: number; href: string }
  | { key: string; kind: "agentReview"; severity: CeoAlertSeverity; botId: string; name: string; count: number; href: string };

/** Agent đang Error → mức cao; agent có việc chờ duyệt → mức vừa. Link Agent Control của bot (có danh sách việc chờ duyệt). */
export function agentAlertsOf(rows: readonly CeoAgentRow[]): CeoAgentAlert[] {
  const out: CeoAgentAlert[] = [];
  for (const r of rows) {
    if (r.status === "error" && r.errorReason)
      out.push({ key: `AGENT_ERROR:${r.id}`, kind: "agentError", severity: "HIGH", botId: r.id, name: r.name, reason: r.errorReason, lanes: r.errorLanes, href: r.href });
  }
  for (const r of rows) {
    if (r.review > 0) out.push({ key: `AGENT_REVIEW:${r.id}`, kind: "agentReview", severity: "MEDIUM", botId: r.id, name: r.name, count: r.review, href: r.href });
  }
  return out;
}

/** 1 dòng của khung Risk alerts (chữ đã dựng theo ngôn ngữ người xem): mức, bằng chứng, việc nên làm, link bản ghi gốc. */
export interface CeoRiskRow {
  key: string;
  severity: CeoAlertSeverity;
  title: string;
  evidence: string;
  action: string;
  href: string;
}

/** Số dòng bằng chứng tối đa lấy từ thẻ cảnh báo cũ (thẻ gom nhiều bản ghi có nhiều dòng). */
export const RISK_EVIDENCE_LINES = 2;

/** Số dòng tối đa của khung Risk alerts. */
export const RISK_ALERT_MAX = 5;

/**
 * Tối đa `max` cảnh báo mức cao nhất. Giữ thứ tự gốc trong cùng mức (danh sách cảnh báo cũ đã xếp sẵn theo mức → nhóm → loại); cùng mức thì
 * cảnh báo cũ (truyền trước) đứng trước cảnh báo agent.
 */
export function topRiskAlerts<T extends { severity: CeoAlertSeverity }>(list: readonly T[], max: number = RISK_ALERT_MAX): T[] {
  return list
    .map((a, i) => ({ a, i }))
    .sort((x, y) => severityRank(y.a.severity) - severityRank(x.a.severity) || x.i - y.i)
    .slice(0, Math.max(0, max))
    .map((x) => x.a);
}
