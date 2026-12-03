// Dữ liệu màn "Quy trình" (Users → Agent AI → Quy trình: danh sách quy trình có tên + sơ đồ 1 quy trình) — chỉ kiểu, client lẫn server
// dùng. Nạp: lib/agent/workflow-board.ts, actions/agent-workflow.ts; giao diện: components/agent-workflow/.

import type { CheckRole, WorkflowSteps, WorkflowType } from "@/lib/agent/workflow-model";

export interface WorkflowItemView {
  key: string;
  code: string;
  title: string;
  href: string | null;
  /** Câu ngắn trạng thái ("Dev đang code"). */
  plain: string;
  /** Lúc vào trạng thái hiện tại (ISO). */
  since: string;
  /** Agent đang làm việc này (tên bot · bản chạy) — theo trạng thái agent báo. */
  agents: string[];
}

export interface WorkflowStepLive {
  items: WorkflowItemView[];
  /** Tổng số việc ở bước (items có thể bị cắt bớt). */
  count: number;
  /** Agent đang làm ở bước này (không trùng). */
  agents: string[];
  /** Thời gian trung bình ở bước (30 ngày gần nhất); null = chưa có lịch sử. */
  avgMs: number | null;
  samples: number;
}

export interface WorkflowHistoryView {
  id: string;
  note: string | null;
  createdBy: string;
  createdAt: string;
  summary: string;
  /** Các bước của bản này giống hệt bản đang dùng (không cần khôi phục). */
  current: boolean;
}

/** 1 dòng trong danh sách quy trình (tab Quy trình). */
export interface WorkflowSummaryView {
  id: string;
  name: string;
  whenToUse: string;
  defaultFor: WorkflowType[];
  archived: boolean;
  /** Số việc đang chạy theo quy trình này (việc người xem đọc được, trạng thái AI chưa Xong). */
  running: number;
  /** "Tắt: … · Luôn chạy: …" / "Như mặc định". */
  summary: string;
  updatedAt: string;
  updatedBy: string;
}

/** Loại → quy trình đang là mặc định (để báo "đang là mặc định của …" khi sửa "Mặc định cho"). */
export type DefaultOwnersView = Partial<Record<WorkflowType, { id: string; name: string }>>;

export interface WorkflowListView {
  workflows: WorkflowSummaryView[];
  /** Việc đang chạy theo quy trình dựng sẵn (loại việc không có quy trình mặc định nào). */
  builtinRunning: number;
  defaultOwners: DefaultOwnersView;
  canEdit: boolean;
  now: string;
}

/** Ô "Ai làm" trên màn sửa: bot đang hoạt động theo vai, người thật chưa khoá, tên người / bot đang được chọn. */
export interface DoerOptionsView {
  bots: { id: string; name: string; role: CheckRole }[];
  people: { id: string; name: string }[];
  /** Tên mọi bot / người đang được chọn trong quy trình (kể cả đã khoá — để hiện + cảnh báo). */
  names: Record<string, string>;
  /** Bot / người đang được chọn mà không còn hoạt động (khoá tài khoản / bot tắt) → cảnh báo đỏ, việc rơi về luật mặc định. */
  unavailable: string[];
}

export interface WorkflowBoardView {
  workflow: WorkflowSummaryView;
  steps: WorkflowSteps;
  /** Lần lưu gần nhất (gửi kèm khi lưu để biết có người sửa trước). */
  updatedAt: string;
  /** Số liệu từng bước — khoá = id bước (bước dựng sẵn + bước tự thêm). */
  live: Record<string, WorkflowStepLive>;
  needsHuman: { count: number; items: WorkflowItemView[] };
  history: WorkflowHistoryView[];
  defaultOwners: DefaultOwnersView;
  canEdit: boolean;
  /** Người xem là admin hệ thống — đổi được "Ai làm" của bước người (owner Q2). */
  isAdmin: boolean;
  /** Bật màn sửa linh hoạt (thêm bước / đổi thứ tự / Ai làm) — cờ WORKFLOW_FLEX_UI=1. */
  flexUi: boolean;
  doers: DoerOptionsView;
  now: string;
}
