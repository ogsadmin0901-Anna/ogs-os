// Dữ liệu màn "Agent đang làm gì" (/agents/live) — đã tuần tự hoá (ngày giờ = chuỗi ISO), client đọc được. Nạp: lib/agent/live-board.ts.

import type { AiState } from "@/lib/agent/pipeline";
import type { AgentRunConfig } from "@/lib/agent/model-label";
import type { ColumnKey, LaneState, OutcomeKind, StepEta, Tone } from "@/lib/agent/live-model";

export interface LiveTask {
  code: string;
  /** null = việc ở space người xem không vào được (chỉ hiện mã). */
  title: string | null;
  href: string | null;
  aiState: AiState | null;
  /** Bước việc đã chọn "Bỏ qua" (vị trí trên thanh bước — live-model skippedStages). */
  skipped?: number[];
}

export interface LiveLane {
  /** `${botId}/${agentName}` (hoặc botId khi bot chưa có bản chạy nào). */
  id: string;
  botId: string;
  botName: string;
  avatarUrl: string | null;
  /** Tên bản chạy (dev-2, tester…); null = chưa biết. */
  agentName: string | null;
  role: string | null;
  /** Model · mức suy nghĩ · trần lượt bản chạy này báo lên (agent_role_profile cùng agentName); null = chưa báo hồ sơ. */
  config: AgentRunConfig | null;
  /** Bot có nhiều bản chạy → hiện tên bản chạy cạnh tên bot. */
  multiInstance: boolean;
  state: LaneState;
  label: string | null;
  detail: string | null;
  since: string | null;
  until: string | null;
  updatedAt: string | null;
  task: LiveTask | null;
  /** Ước lượng thời gian của bước đang chạy (chỉ làn đang làm có tên bước); null = không áp dụng. */
  eta: StepEta | null;
}

export interface QueueItem {
  key: string;
  code: string;
  title: string;
  href: string | null;
  aiState: AiState | null;
  /** Câu trạng thái ngắn (Dev đang code…). */
  plain: string;
  reason?: string;
  tone?: Tone;
}

export interface BotQueue {
  doing: QueueItem[];
  todo: QueueItem[];
  waiting: QueueItem[];
  needsHuman: number;
}

export interface PipelinePerson {
  name: string;
  avatarUrl: string | null;
  isBot: boolean;
}

export interface PipelineCard {
  key: string;
  code: string;
  title: string;
  href: string | null;
  aiState: AiState;
  plain: string;
  assignee: PipelinePerson | null;
  manager: string | null;
  since: string;
  stuck: boolean;
  isSubtask: boolean;
}

export interface PipelineColumnView {
  key: ColumnKey;
  title: string;
  cards: PipelineCard[];
}

export interface TodayStats {
  done: number;
  returns: number;
  needsHuman: number;
  waitingApproval: number;
  working: number;
  total: number;
}

export interface LiveBoardData {
  now: string;
  lanes: LiveLane[];
  /** Hàng việc theo bot (id user bot). */
  queues: Record<string, BotQueue>;
  columns: PipelineColumnView[];
  today: TodayStats;
}

export interface AgentOutcomeView {
  id: string;
  kind: OutcomeKind;
  label: string;
  code: string | null;
  title: string | null;
  href: string | null;
  at: string;
}
