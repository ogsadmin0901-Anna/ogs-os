// Phiên trao đổi yêu cầu với Claude (giọng nói / chat qua connector OS) → danh sách US → Discovery.
// Spec: docs/superpowers/specs/2026-11-23-voice-discussion-discovery-design.md. File này THUẦN (dùng chung server + client).

export const DISCUSSION_PRIORITIES = ["HIGH", "MEDIUM", "LOW"] as const;
export type DiscussionPriority = (typeof DISCUSSION_PRIORITIES)[number];

export const DISCUSSION_STORY_STATUSES = ["PENDING", "ADDED", "DROPPED"] as const;
export type DiscussionStoryStatus = (typeof DISCUSSION_STORY_STATUSES)[number];

/** Nơi mục Discovery được tạo: bảng Feedback (Idea) hoặc mục intake PROPOSED (WorkItem). */
export type DiscoveryKind = "feedback" | "work_item";

export const DISCUSSION_LIMITS = {
  title: 200,
  summary: 6_000,
  story: 1_000,
  acceptanceItem: 300,
  acceptanceMin: 1,
  acceptanceMax: 6,
  storiesMax: 15,
} as const;

/** 1 US Claude đề xuất (đầu vào save_discussion). */
export interface DiscussionStoryInput {
  title: string;
  /** "Là … muốn … để …". */
  story: string;
  acceptance: string[];
  priority: DiscussionPriority;
}

export interface DiscussionStoryView extends DiscussionStoryInput {
  id: string;
  /** Số đọc cho người nghe (1..n). */
  position: number;
  status: DiscussionStoryStatus;
  /** Mục Discovery đã tạo (khi ADDED): mã (vd EXC-123 / "Feedback #…") + link trong OS. */
  discovery: { kind: DiscoveryKind; label: string; href: string } | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

/** 1 dòng trong khung "Đề xuất từ trao đổi với Claude". */
export interface DiscussionSessionSummary {
  id: string;
  title: string;
  createdAt: string;
  createdBy: string;
  project: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
  pendingCount: number;
  totalCount: number;
}

export interface DiscussionDetail extends DiscussionSessionSummary {
  spaceId: string;
  summaryMd: string;
  stories: DiscussionStoryView[];
  /** Người xem được quyết (thành viên space có quyền tạo mục). */
  canDecide: boolean;
}

/** Kết quả quyết: đã đưa / đã bỏ / bỏ qua (kèm lý do ngắn). */
export interface DecideResult {
  added: { storyId: string; position: number; label: string; href: string }[];
  dropped: { storyId: string; position: number }[];
  skipped: { storyId: string; position: number | null; reason: string }[];
  pendingLeft: number;
}
