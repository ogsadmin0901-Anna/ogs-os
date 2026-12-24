// Kiểu dữ liệu Data Hub (OGS-83) gửi từ server xuống màn hình — THUẦN, không import server. Ngày giờ = chuỗi ISO, ngày = "YYYY-MM-DD".

import type { ControlAction } from "@/lib/agent/control-model";
import type { KpiGrain } from "@/lib/data-hub/kpi-model";

/**
 * Tab của trang Hệ thống (OGS-183 — trước là Data Hub), đúng thứ tự Mockup V6.3 (OGS-214): Điều khiển Agent · Từ điển KPI · Nhập dữ liệu
 * lần đầu (OGS-206 — loại Khách hàng) · Quyền theo vai trò ("roles", chỉ người có modulemap.view (CEO) thấy) · Không gian ("spaces" —
 * OGS-238: mọi space → cài đặt + thành viên & vai trò; cùng quyền với Quyền theo vai trò).
 */
export type DataHubTab = "agents" | "kpi" | "import" | "roles" | "spaces";
export const DATA_HUB_TABS: readonly DataHubTab[] = ["agents", "kpi", "import", "roles", "spaces"];

/** Tab chỉ CEO / Admin thấy (quyền modulemap.view) — người khác không thấy, mở thẳng link → Không có quyền. */
export const CEO_ONLY_DATA_HUB_TABS: readonly DataHubTab[] = ["roles", "spaces"];

export function parseDataHubTab(v: string | string[] | undefined): DataHubTab {
  const s = Array.isArray(v) ? v[0] : v;
  return s === "kpi" || s === "import" || s === "roles" || s === "spaces" ? s : "agents";
}

/** Tab người xem thấy: bỏ "Quyền theo vai trò" + "Không gian" khi không có quyền xem bảng quyền (không phải CEO / Admin). */
export function visibleDataHubTabs(canViewRoles: boolean): DataHubTab[] {
  return DATA_HUB_TABS.filter((t) => canViewRoles || !CEO_ONLY_DATA_HUB_TABS.includes(t));
}

export interface PersonRef {
  id: string;
  name: string;
}

// ---------- Agent Control ----------

export interface AgentListRow {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  stopped: boolean;
  readOnly: boolean;
  /** Agent owner (ô picUserId — OGS-206). */
  pic: PersonRef | null;
  lastRunAt: string | null;
  /** OGS-206 — thẻ agent theo Mockup: mô tả (Mục tiêu), Đọc (Dữ liệu được đọc), Quyền ghi (Phạm vi), Lịch. */
  goal: string | null;
  dataAllowed: string | null;
  scope: string | null;
  schedule: string | null;
  /** Số việc của agent đang chờ người duyệt / trả lời (nhãn "Chờ duyệt"). */
  waitingApprovals: number;
  cost: AgentCostView;
}

/** OGS-206 — trần + chi phí tháng (₫) của 1 agent. Số ₫ = costUsd × tỷ giá hiện tại, làm tròn; null = chưa đặt tỷ giá. */
export interface AgentCostView {
  capPerTaskVnd: number | null;
  capMonthlyVnd: number | null;
  /** Tháng dương lịch hiện tại (giờ VN). */
  monthCostVnd: number | null;
  monthCostUsd: number;
  /** MANUAL | MONTHLY_CAP | null. */
  pauseReason: "MANUAL" | "MONTHLY_CAP" | null;
  /** Agent owner hiện là người thật đang hoạt động (bật agent được). */
  ownerActive: boolean;
}

/** OGS-206 — tỷ giá USD→₫ trong cấu hình (chữ đã lưu, null = chưa đặt). */
export interface UsdVndRateView {
  value: string | null;
  updatedAt: string | null;
}

/** OGS-206 — đầu tab Điều khiển Agent (Mockup W12): 4 thẻ số + Nhật ký chạy gần nhất. */
export interface AgentOverviewView {
  enabled: number;
  total: number;
  runsToday: number;
  approvalsWaiting: number;
  errors7d: number;
  recentRuns: { id: string; at: string; agentName: string; botName: string; ok: boolean; error: string | null; task: TaskRefView | null }[];
  rate: UsdVndRateView;
}

/** OGS-206 — Nhật ký chi phí 1 agent trong 1 tháng (50 dòng / trang, mới nhất trước). */
export interface AgentCostLogView {
  month: string;
  page: number;
  pageSize: number;
  total: number;
  /** Tỷ giá dùng để đổi (hiện tại); null = chưa đặt → cột ₫ trống. */
  rate: number | null;
  rows: { id: string; at: string; task: TaskRefView | null; costUsd: number; costVnd: number | null; missingCost: boolean }[];
}

/** Việc trỏ từ log: title / href null = người xem không có quyền xem việc đó (chỉ hiện mã). */
export interface TaskRefView {
  code: string;
  title: string | null;
  href: string | null;
}

export interface AgentProfileView {
  goal: string | null;
  scope: string | null;
  dataAllowed: string | null;
  approvalNeeded: string | null;
  picUserId: string | null;
  schedule: string | null;
  stopCondition: string | null;
  updatedAt: string;
  updatedBy: string | null;
}

export interface AgentRunView {
  id: string;
  at: string;
  agentName: string;
  role: string;
  task: TaskRefView | null;
  step: string;
  ok: boolean;
  error: string | null;
  durationMs: number;
}

export type LiveStateKey = "working" | "idle" | "paused" | "waiting" | "error" | "offline" | "unknown";

export interface AgentLiveView {
  agentName: string;
  state: LiveStateKey;
  label: string | null;
  task: TaskRefView | null;
  updatedAt: string;
}

export interface MemorySearchView {
  id: string;
  at: string;
  /** null = ẩn theo quyền (chỉ người sửa được Agent Control thấy từ khoá). */
  query: string | null;
  task: TaskRefView | null;
  results: number;
  used: number;
}

export interface ApprovalView {
  task: TaskRefView;
  /** Nhãn dây chuyền ai:* đang chờ. */
  state: string;
  updatedAt: string;
}

export interface ControlLogView {
  id: string;
  at: string;
  action: ControlAction;
  actor: string | null;
  reason: string | null;
  detail: string | null;
}

export interface AgentDetailView {
  bot: { id: string; name: string; username: string; avatarUrl: string | null; locked: boolean };
  stopped: boolean;
  readOnly: boolean;
  profile: AgentProfileView | null;
  runs: AgentRunView[];
  live: AgentLiveView[];
  sourceTasks: TaskRefView[];
  memorySearches: MemorySearchView[];
  approvals: ApprovalView[];
  pendingQuestions: number;
  logs: ControlLogView[];
  /** OGS-206. */
  cost: AgentCostView;
  /** Tên Agent owner (người xem không sửa được hồ sơ vẫn thấy). */
  ownerName: string | null;
}

// ---------- Từ điển KPI ----------

export interface KpiListRow {
  id: string;
  code: string;
  name: string;
  grain: KpiGrain;
  timezone: string;
  currentVersionNo: number | null;
  snapshotCount: number;
  usageCount: number;
}

export interface KpiVersionView {
  id: string;
  versionNo: number;
  definition: string;
  /** null khi không có công thức HOẶC người xem không có quyền — xem `formulaHidden`. */
  formula: string | null;
  effectiveFrom: string;
  createdBy: string | null;
  createdAt: string;
}

export interface KpiSnapshotView {
  id: string;
  period: string;
  value: number;
  versionNo: number;
  lockedBy: string | null;
  lockedAt: string;
  note: string | null;
}

export interface KpiUsageView {
  id: string;
  name: string;
  path: string;
}

export interface KpiDetailView {
  id: string;
  code: string;
  name: string;
  definition: string | null;
  source: string | null;
  grain: KpiGrain;
  timezone: string;
  versions: KpiVersionView[];
  snapshots: KpiSnapshotView[];
  usages: KpiUsageView[];
  /** Người xem không có quyền "Xem công thức nội bộ" → công thức đã bị bỏ ở server. */
  formulaHidden: boolean;
  /** Ngày hiệu lực gợi ý / sớm nhất cho phiên bản mới ("YYYY-MM-DD"). */
  suggestedEffectiveFrom: string;
  earliestEffectiveFrom: string | null;
  /** Kỳ đã chốt + phiên bản (id, số, hiệu lực từ) để form Chốt số báo trước bản sẽ ghi. */
  versionFacts: { id: string; versionNo: number; effectiveFrom: string }[];
}

export interface ComputedFieldView {
  key: string;
  name: string;
  file: string | null;
  fn: string | null;
  formula: string | null;
  note: string;
}
