import { Lightbulb, Signpost, TriangleAlert, type LucideIcon } from "lucide-react";
import type { GoalDecisionStatus, GoalNoteKind } from "@prisma/client";
import { GOAL_NOTE_BODY_MAX, GOAL_NOTE_TITLE_MAX } from "@/lib/goal-status";
import type { GoalNoteItem } from "@/lib/goal-types";
import type { Translate } from "@/i18n/translate";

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

export const GOAL_NOTE_KIND_META = (t: Translate): Record<GoalNoteKind, GoalNoteKindMeta> => ({
  LEARNING: {
    noun: t("baiHocDanhTu"),
    description: t("baiHocRutRaKhi"),
    emptyTitle: t("chuaCoLearningNao"),
    titlePlaceholder: t("vDChotPhamViSom"),
    bodyPlaceholder: t("chuyenGiDaXayRa"),
    Icon: Lightbulb,
  },
  RISK: {
    noun: t("ruiRo"),
    description: t("ruiRoCoTheLam"),
    emptyTitle: t("chuaGhiNhanRuiRo"),
    titlePlaceholder: t("vDThieuDevBackendTrong"),
    bodyPlaceholder: t("anhHuongToiGoalKha"),
    Icon: TriangleAlert,
  },
  DECISION: {
    noun: t("quyetDinh"),
    description: t("quyetDinhQuanTrongVa"),
    emptyTitle: t("chuaCoQuyetDinhNao"),
    titlePlaceholder: t("vDDungFirebaseChoPush"),
    bodyPlaceholder: t("boiCanhCacPhuongAn"),
    Icon: Signpost,
  },
});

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
