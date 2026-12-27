// Các mục của tab Discovery (UI) — module THUẦN (client + server), chỉ import KIỂU từ @prisma/client.
// Public qua @/lib/intake (re-export), nơi dùng không import thẳng file này. Luật quyết định: src/lib/intake.ts.

import type { Prisma, WorkItemIntake } from "@prisma/client";

/** Mục "Đã vào Backlog" của tab Discovery chỉ hiện việc được chọn Làm ngay trong N ngày gần nhất. */
export const ACCEPTED_RECENT_DAYS = 30;

/** 5 mục của tab, theo thứ tự hiển thị (segmented control). */
export const DISCOVERY_SECTIONS = ["proposed", "next", "later", "acceptedRecent", "declined"] as const;
export type DiscoverySection = (typeof DISCOVERY_SECTIONS)[number];

export const DISCOVERY_SECTION_LABEL: Record<DiscoverySection, string> = {
  proposed: "Cần quyết định",
  next: "Tiếp theo",
  later: "Để sau",
  acceptedRecent: "Đã vào Backlog",
  declined: "Không làm",
};
// Câu gợi ý / trạng thái trống của tab (chỉ UI): src/components/spaces/intake/intake-copy.ts.

/** Mục ↔ trạng thái intake của các dòng trong mục. */
export const SECTION_INTAKE: Record<DiscoverySection, WorkItemIntake> = {
  proposed: "PROPOSED",
  next: "NEXT",
  later: "LATER",
  acceptedRecent: "ACCEPTED",
  declined: "DECLINED",
};

export const INTAKE_SECTION: Record<WorkItemIntake, DiscoverySection> = {
  PROPOSED: "proposed",
  NEXT: "next",
  LATER: "later",
  ACCEPTED: "acceptedRecent",
  DECLINED: "declined",
};

/** Mục xếp theo backlogOrder và kéo thả xếp hạng được (reorderBacklog). Hai mục còn lại: mới quyết định nhất trước. */
export const RANKED_SECTIONS: ReadonlySet<DiscoverySection> = new Set<DiscoverySection>(["proposed", "next", "later"]);

/** Tham số URL chọn mục: `?state=proposed|next|later|accepted|declined` (mặc định proposed). */
export const DISCOVERY_STATE_PARAM = "state";
export const DISCOVERY_STATE_VALUE: Record<DiscoverySection, string> = {
  proposed: "proposed",
  next: "next",
  later: "later",
  acceptedRecent: "accepted",
  declined: "declined",
};

/** `?state=` → mục; giá trị lạ / thiếu → "proposed". */
export function parseDiscoverySection(raw: string | string[] | undefined | null): DiscoverySection {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return DISCOVERY_SECTIONS.find((section) => DISCOVERY_STATE_VALUE[section] === value) ?? "proposed";
}

/** Đường dẫn tab Discovery của space (Roadmap / panel epic link tới), tuỳ chọn mục + epic. */
export function discoveryPath(spaceId: string, opts: { section?: DiscoverySection; epicId?: string } = {}): string {
  const params = new URLSearchParams();
  if (opts.section && opts.section !== "proposed") params.set(DISCOVERY_STATE_PARAM, DISCOVERY_STATE_VALUE[opts.section]);
  if (opts.epicId) params.set("epic", opts.epicId);
  const query = params.toString();
  return `/spaces/${spaceId}/discovery${query ? `?${query}` : ""}`;
}

/**
 * Cột của 1 dòng tab Discovery. Khớp FilterableItem của @/lib/backlog-filter (title, assignee, product, parent.product,
 * release, workItemType, subtasks.assignee) → dùng thẳng matchesBacklogFilters / collectProducts / collectAssignees.
 */
export const INTAKE_ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  priority: true,
  points: true,
  estimate: true,
  deadline: true,
  taskNumber: true, taskCode: true,
  backlogOrder: true,
  createdAt: true,
  updatedAt: true,
  spaceId: true,
  typeId: true,
  parentId: true,
  sprintId: true,
  releaseId: true,
  intake: true,
  intakeNote: true,
  intakeDecidedAt: true,
  // Dự án + điểm PO (spec 2026-11-10 mục 4.4): dòng hiện Dự án · Impact / Reach / Effort · Ưu tiên; "Làm ngay" chờ plan / chờ Agent lên plan.
  discoveryProjectId: true,
  discoveryProject: { select: { id: true, name: true, plannerId: true, planStatus: true } },
  discoveryImpact: true,
  discoveryReach: true,
  discoveryEffort: true,
  // Chủ của item — UI ẩn kéo thả / đổi Epic trên việc của người khác (quyền "của mình", server kiểm lại).
  reporterId: true,
  assigneeId: true,
  ownerId: true,
  workItemType: { select: { id: true, name: true, icon: true, color: true } },
  parent: {
    select: {
      id: true,
      title: true,
      taskNumber: true, taskCode: true,
      product: { select: { id: true, name: true } },
      goal: { select: { id: true, title: true } },
      // Epic cha thuộc dự án nào — mục "Làm ngay" đã được PO nhận khi Epic cha thuộc đúng dự án của mục.
      projectGroup: { select: { projectId: true } },
    },
  },
  product: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true, avatarUrl: true } },
  reporter: { select: { id: true, name: true, avatarUrl: true } },
  intakeDecidedBy: { select: { id: true, name: true, avatarUrl: true } },
  sprint: { select: { id: true, name: true, status: true } },
  release: { select: { id: true, name: true } },
  subtasks: { select: { status: true, assignee: { select: { id: true, name: true, avatarUrl: true } } } },
  _count: { select: { subtasks: true, comments: true } },
} satisfies Prisma.WorkItemSelect;

/** 1 dòng của tab Discovery (kết quả getDiscoveryItems). Epic cha người xem không thấy được → parent = null. */
export type IntakeItem = Prisma.WorkItemGetPayload<{ select: typeof INTAKE_ITEM_SELECT }>;

/** Số dòng của từng mục (acceptedRecent = Làm ngay trong ACCEPTED_RECENT_DAYS ngày gần nhất). */
export type IntakeCounts = Record<DiscoverySection, number>;

/** Danh sách dòng của từng mục. */
export type DiscoveryLists = Record<DiscoverySection, IntakeItem[]>;

/** Kết quả getDiscoveryItems: 5 mục + đếm (đếm đúng kể cả khi danh sách bị cắt ở DISCOVERY_LIST_MAX) + cờ quyền. */
export interface DiscoveryItems extends DiscoveryLists {
  counts: IntakeCounts;
  /** Người xem quyết định được (chọn nhiều, menu quyết định): quyền "issue.decide" của space — như decideIntake. */
  canEdit: boolean;
  /**
   * Người xem xếp hạng (kéo thả) / đổi Epic MỌI việc: "Sửa việc của người khác" ("issue.edit") — như reorderBacklog /
   * updateWorkItem.
   */
  canRank: boolean;
  /**
   * Chỉ việc của mình (mình tạo / được giao / phụ trách): "Sửa việc của mình" — kéo đổi chỗ việc của mình (việc người khác
   * giữ nguyên thứ tự), đổi Epic của việc mình.
   */
  canRankOwn: boolean;
  /** Người xem đề xuất được (quyền "create" của space). */
  canCreate: boolean;
}

/** Số dòng tối đa mỗi mục trả về (counts vẫn là số thật). */
export const DISCOVERY_LIST_MAX = 500;

/** Đếm 0 cho mọi mục (space không có Discovery). */
export function emptyIntakeCounts(): IntakeCounts {
  return { proposed: 0, next: 0, later: 0, acceptedRecent: 0, declined: 0 };
}
