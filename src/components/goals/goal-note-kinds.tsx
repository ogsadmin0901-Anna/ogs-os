import { Lightbulb, Signpost, TriangleAlert, type LucideIcon } from "lucide-react";
import type { GoalDecisionStatus, GoalNoteKind } from "@prisma/client";
import { GOAL_NOTE_BODY_MAX, GOAL_NOTE_TITLE_MAX } from "@/lib/goal-status";
import type { GoalNoteItem } from "@/lib/goal-types";

// Từ vựng dùng chung cho 3 tab Learnings / Risks / Decisions của goal (tab, form, thẻ).

export interface GoalNoteKindMeta {
  /** Danh từ trong nút / toast / aria: "Thêm learning", "Xoá rủi ro"… */
  noun: string;
  /** Mô tả ngắn đầu tab + empty state. */
  description: string;
  emptyTitle: string;
  titlePlaceholder: string;
  bodyPlaceholder: string;
  Icon: LucideIcon;
}

export const GOAL_NOTE_KIND_META: Record<GoalNoteKind, GoalNoteKindMeta> = {
  LEARNING: {
    noun: "learning",
    description: "Bài học rút ra khi làm goal — điều nên lặp lại hoặc tránh.",
    emptyTitle: "Chưa có learning nào",
    titlePlaceholder: "VD: Chốt phạm vi sớm giúp tránh làm lại",
    bodyPlaceholder: "Chuyện gì đã xảy ra, rút ra điều gì, lần sau làm khác thế nào…",
    Icon: Lightbulb,
  },
  RISK: {
    noun: "rủi ro",
    description: "Rủi ro có thể làm goal trượt. Đánh dấu “đã xử lý” khi không còn là rủi ro.",
    emptyTitle: "Chưa ghi nhận rủi ro nào",
    titlePlaceholder: "VD: Thiếu dev backend trong tháng 7",
    bodyPlaceholder: "Ảnh hưởng tới goal, khả năng xảy ra, cách giảm thiểu…",
    Icon: TriangleAlert,
  },
  DECISION: {
    noun: "quyết định",
    description: "Quyết định quan trọng và lý do — để cả team hiểu vì sao.",
    emptyTitle: "Chưa có quyết định nào",
    titlePlaceholder: "VD: Dùng Firebase cho push notification",
    bodyPlaceholder: "Bối cảnh, các phương án đã cân nhắc, lý do chọn…",
    Icon: Signpost,
  },
};

/** Khớp createGoalNoteSchema / updateGoalNoteSchema (src/lib/validations/goal.ts). */
export const NOTE_TITLE_MAX = GOAL_NOTE_TITLE_MAX;
export const NOTE_BODY_MAX = GOAL_NOTE_BODY_MAX;

/** Viền focus bàn phím cho các nút trong tab. */
export const NOTE_FOCUS_RING =
  "outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1";

/**
 * 1 mục hiển thị trong tab (GoalNoteItem của goal, hoặc Learning của dự án — src/lib/projects/types.ts ProjectNoteItem).
 * resolvedAt chỉ có nghĩa với Risk.
 */
export type NoteViewItem = Pick<GoalNoteItem, "id" | "kind" | "title" | "body" | "createdAt" | "author"> & {
  resolvedAt?: Date | null;
} & Partial<Pick<GoalNoteItem, "decider" | "dueDate" | "reason" | "status">>;

/** Trường riêng của Decision (OGS-78): người quyết, hạn "YYYY-MM-DD", lý do. */
export interface DecisionValues {
  deciderId: string | null;
  dueDate: string | null;
  reason: string;
}

/** Giá trị form thêm / sửa (khớp GoalNoteFormValues). */
export interface NoteValues {
  title: string;
  body: string;
  /** Chỉ Decision của goal. */
  decision?: DecisionValues;
}

/**
 * Server action của tab — mặc định là của goal (goal-note-hooks.tsx goalNoteApi). Trang dự án truyền bộ của dự án
 * (src/actions/project-activity.ts). Hàm ném lỗi → toast actionErrorMessage.
 */
export interface NoteApi {
  create: (values: NoteValues) => Promise<unknown>;
  update: (id: string, values: NoteValues) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
  /** Chỉ Risk của goal. */
  setResolved?: (id: string, resolved: boolean) => Promise<unknown>;
  /** Chỉ Decision của goal (OGS-78): Chờ quyết → Đã quyết / Hủy, mở lại về Chờ quyết. */
  setDecisionStatus?: (id: string, status: GoalDecisionStatus) => Promise<unknown>;
}

/** Chữ riêng của nơi dùng tab (không truyền = chữ của goal). */
export interface NoteCopy {
  description?: string;
  emptyTitle?: string;
  /** Câu dưới empty state khi người xem không thêm được. */
  noWriteHint?: string;
}
