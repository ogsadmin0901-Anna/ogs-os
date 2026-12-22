// Kiểu dữ liệu Data Hub (OGS-83) gửi từ server xuống màn hình — THUẦN, không import server. Ngày giờ = chuỗi ISO, ngày = "YYYY-MM-DD".

import type { ControlAction } from "@/lib/agent/control-model";
import type { KpiGrain } from "@/lib/data-hub/kpi-model";

/**
 * Tab của trang Hệ thống (OGS-183 — trước là Data Hub), đúng thứ tự Mockup V6.3 (OGS-214): Điều khiển Agent · Từ điển KPI · Nhập dữ liệu
 * lần đầu ("Đang xây dựng" — nội dung ở OGS-206) · Quyền theo vai trò ("roles", chỉ người có modulemap.view (CEO) thấy).
 */
export type DataHubTab = "agents" | "kpi" | "import" | "roles";
export const DATA_HUB_TABS: readonly DataHubTab[] = ["agents", "kpi", "import", "roles"];

export function parseDataHubTab(v: string | string[] | undefined): DataHubTab {
  const s = Array.isArray(v) ? v[0] : v;
  return s === "kpi" || s === "import" || s === "roles" ? s : "agents";
}

/** Tab người xem thấy: bỏ "Quyền theo vai trò" khi không có quyền xem bảng quyền. */
export function visibleDataHubTabs(canViewRoles: boolean): DataHubTab[] {
  return DATA_HUB_TABS.filter((t) => t !== "roles" || canViewRoles);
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
  pic: PersonRef | null;
  lastRunAt: string | null;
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
