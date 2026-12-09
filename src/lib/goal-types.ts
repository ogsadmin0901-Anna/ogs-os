import type { GoalStatus, GoalIndicatorType, GoalDifficulty, GoalNoteKind, GoalDecisionStatus, WorkItemStatus } from "@prisma/client";

// Kiểu dữ liệu Goal dùng chung server ↔ client. File THƯỜNG (không "use server") —
// client component không được import (kể cả type) từ file "use server".

export interface GoalPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface GoalRef {
  id: string;
  title: string;
}

export interface ProductRef {
  id: string;
  name: string;
}

/** Dòng KR trong danh sách / tab Key Results. */
export interface GoalKrItem {
  id: string;
  goalId: string;
  title: string;
  description: string | null;
  status: GoalStatus;
  score: number | null;
  owner: GoalPerson | null;
  startDate: Date | null;
  endDate: Date | null;
  lastUpdateAt: Date | null;
  /** Chỉ số đo (tuỳ chọn): Target = mục tiêu; Current = số đã đạt (đổi qua update). */
  targetValue: number | null;
  currentValue: number | null;
  /** Người xem sửa / đăng update được KR này (goal-rules.ts: sửa được goal, hoặc PIC của KR có goals.edit_own). */
  canEdit: boolean;
}

/** Node cây goal cho trang /goals (goal cha → goal con; KR treo dưới goal). */
export interface GoalListNode {
  id: string;
  title: string;
  status: GoalStatus;
  score: number | null;
  owner: GoalPerson | null;
  product: ProductRef | null;
  parentId: string | null;
  startDate: Date | null;
  endDate: Date | null;
  updatedAt: Date;
  /** Lần đăng update gần nhất (null = chưa cập nhật). */
  lastUpdateAt: Date | null;
  /** Số epic đang link (thông tin, không tính tiến độ). */
  epicCount: number;
  keyResults: GoalKrItem[];
  children: GoalListNode[];
  /** Người xem sửa được goal (goals.edit, hoặc goals.edit_own khi là PIC / người tạo) — goal-rules.ts. */
  canEdit: boolean;
  /** Người xem xoá được goal (goals.delete, hoặc goals.delete_own khi là PIC / người tạo). */
  canDelete: boolean;
}

export interface GoalChildItem {
  id: string;
  title: string;
  status: GoalStatus;
  score: number | null;
  owner: GoalPerson | null;
  endDate: Date | null;
}

/** Dữ liệu trang chi tiết goal. */
export interface GoalDetailData {
  id: string;
  title: string;
  description: string | null;
  status: GoalStatus;
  score: number | null;
  startDate: Date | null;
  endDate: Date | null;
  indicatorType: GoalIndicatorType | null;
  difficulty: GoalDifficulty | null;
  createdAt: Date;
  updatedAt: Date;
  lastUpdateAt: Date | null;
  owner: GoalPerson | null;
  createdBy: GoalPerson | null;
  product: ProductRef | null;
  parent: (GoalRef & { status: GoalStatus }) | null;
  children: GoalChildItem[];
  keyResults: GoalKrItem[];
  epicCount: number;
  /** Quyền của NGƯỜI XEM trên goal này (goal-rules.ts) — UI ẩn nút theo đây, server kiểm lại cùng luật. */
  canEdit: boolean;
  canDelete: boolean;
  /** Thêm Learnings / Risks / Decisions: sửa được goal, hoặc PIC của 1 KR trong goal (goals.edit_own). */
  canWriteNotes: boolean;
}

export interface GoalPickerOption {
  id: string;
  title: string;
  status: GoalStatus;
  parentId: string | null;
}

/** 1 update kiểu Jira (goal hoặc KR). */
export interface GoalUpdateItem {
  id: string;
  goalId: string | null;
  keyResultId: string | null;
  status: GoalStatus;
  score: number | null;
  previousStatus: GoalStatus | null;
  previousScore: number | null;
  targetDate: Date | null;
  previousTargetDate: Date | null;
  /** Chỉ update của KR: số Current sau / trước update (null = chưa có). */
  currentValue: number | null;
  previousCurrentValue: number | null;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  author: GoalPerson;
}

/** Learning / Risk / Decision của goal. */
export interface GoalNoteItem {
  id: string;
  goalId: string;
  kind: GoalNoteKind;
  title: string;
  body: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  author: GoalPerson;
  /** OGS-78 — chỉ Decision: người quyết, hạn (@db.Date), lý do, trạng thái. */
  decider: GoalPerson | null;
  dueDate: Date | null;
  reason: string | null;
  status: GoalDecisionStatus;
}

/** Epic đang gắn với goal (tab Epic của goal). */
export interface GoalEpicItem {
  id: string;
  /** "APP-12" — null nếu chưa có số. */
  key: string | null;
  title: string;
  status: WorkItemStatus;
  space: { id: string; name: string; key: string } | null;
  assignee: GoalPerson | null;
  startDate: Date | null;
  endDate: Date | null;
  /** Thông tin tham khảo (không ảnh hưởng trạng thái goal). */
  childTotal: number;
  childDone: number;
  /** User được sửa epic này (edit_issue của space) → được gắn / gỡ goal. */
  canEdit: boolean;
}

/** Goal hiện trên Timeline của 1 space (có ≥1 epic của space link tới). */
export interface TimelineGoal {
  id: string;
  title: string;
  status: GoalStatus;
  score: number | null;
  startDate: Date | null;
  endDate: Date | null;
  owner: GoalPerson | null;
}
