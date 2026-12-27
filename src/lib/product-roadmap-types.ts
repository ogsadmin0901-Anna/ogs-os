// Kiểu dữ liệu của tab Roadmap trong space Scrum (/spaces/[spaceId]/roadmap). 2 kiểu xem trên cùng dữ liệu:
// - DÒNG THỜI GIAN (mặc định, roadmap-timeline.ts): trục tháng / quý, làn = goal hoặc sản phẩm, mỗi epic 1 thanh dày;
// - BẢNG GIAI ĐOẠN (product-roadmap.ts): cột Đang làm · Tiếp theo · Sau này · Chưa lên lịch, hàng = goal, mỗi epic 1 thẻ.
// THUẦN (chỉ type + hằng số) — dùng được ở client lẫn server.
//
// Cột của epic: WorkItem.roadmapStage (enum RoadmapStage) — null = TỰ XẾP theo tiến độ (deriveRoadmapStage):
//   epic đang làm / có việc trong sprint đang chạy → Đang làm; có ngày kết thúc / có việc trong sprint sắp tới → Tiếp theo;
//   còn lại → Chưa lên lịch. "Sau này" chỉ có khi người dùng kéo vào. Kéo thẻ sang cột khác = ghi giá trị tường minh
//   (kể cả UNSCHEDULED); "Về tự xếp" = ghi lại null. Thứ tự trong cột: WorkItem.roadmapRank (null = sau các thẻ đã xếp).

import type { ReleaseStatus, RoadmapStage, WorkItemStatus } from "@prisma/client";
import type { TimelineGoal } from "@/lib/goal-types";
import type { WorkItemStage } from "@/lib/work-item-stage";

export type { RoadmapStage };

/** Không có ?product= → mọi sản phẩm của space (giá trị "tất cả" của bộ chọn — khớp allValue mặc định của CustomSelect). */
export const ALL_PRODUCTS_KEY = "all";
/** ?product=none → epic không gắn sản phẩm. */
export const NO_PRODUCT_KEY = "none";
/** Bí danh URL cho người đang xem (?assignee=me) và giá trị "chưa gán" (cùng giá trị với Backlog). */
export const ME = "me";
export const NO_ASSIGNEE = "none";

/** Tham số URL của Roadmap. */
export const ROADMAP_PARAMS = {
  product: "product",
  group: "group",
  assignee: "assignee",
  q: "q",
  done: "done",
} as const;

/** Hàng của bảng: theo goal hoặc không nhóm. */
export const ROADMAP_GROUPS = ["goal", "none"] as const;
export type RoadmapGroup = (typeof ROADMAP_GROUPS)[number];
export const DEFAULT_ROADMAP_GROUP: RoadmapGroup = "goal";
export const ROADMAP_GROUP_LABEL: Record<RoadmapGroup, string> = {
  goal: "Theo goal",
  none: "Không nhóm",
};

/** Thứ tự cột trên bảng. */
export const ROADMAP_STAGES = ["NOW", "NEXT", "LATER", "UNSCHEDULED"] as const satisfies readonly RoadmapStage[];

export const ROADMAP_STAGE_LABEL: Record<RoadmapStage, string> = {
  NOW: "Đang làm",
  NEXT: "Tiếp theo",
  LATER: "Sau này",
  UNSCHEDULED: "Chưa lên lịch",
};

/** Câu giải thích dưới tên cột. */
export const ROADMAP_STAGE_HINT: Record<RoadmapStage, string> = {
  NOW: "Đang triển khai",
  NEXT: "Làm ngay sau phần đang làm",
  LATER: "Đã tính, chưa tới lúc",
  UNSCHEDULED: "Chưa xếp vào kế hoạch",
};

/** Vì sao thẻ tự nằm ở cột này (roadmapStage = null). */
export type RoadmapStageReason = "epic-in-progress" | "active-sprint" | "end-date" | "planned-sprint" | "nothing" | "manual";

export const ROADMAP_REASON_LABEL: Record<RoadmapStageReason, string> = {
  "epic-in-progress": "Tự xếp: epic đang thực hiện",
  "active-sprint": "Tự xếp: có việc trong sprint đang chạy",
  "end-date": "Tự xếp: epic đã có ngày kết thúc",
  "planned-sprint": "Tự xếp: có việc trong sprint sắp tới",
  nothing: "Tự xếp: chưa có ngày, chưa vào sprint",
  manual: "Đã xếp tay",
};

/** Giới hạn số dòng tải về (vượt → cờ `capped`, trang hiện cảnh báo). */
export const EPIC_CAP = 500;
export const ITEM_CAP = 3000;

export interface RoadmapRef {
  id: string;
  name: string;
}

/** Người (phụ trách) — ảnh đại diện nếu có. */
export interface RoadmapPerson extends RoadmapRef {
  avatarUrl?: string | null;
}

export interface RoadmapSpace {
  id: string;
  key: string;
  name: string;
}

export interface RoadmapEpic {
  id: string;
  /** Mã TASK-#### hiện cho người dùng (null khi chưa có mã — OGS-331: không dùng khoá KEY-n). */
  key: string | null;
  title: string;
  status: WorkItemStatus;
  stage: WorkItemStage;
  spaceId: string;
  product: RoadmapRef | null;
  /** Ngày kết thúc hợp lệ (năm 2000–2100). */
  endDate: Date | null;
  /** Ngày bắt đầu hợp lệ (năm 2000–2100). */
  startDate: Date | null;
  /** Hạn (deadline) hợp lệ — dòng thời gian dùng khi epic chưa có ngày kết thúc. */
  deadline: Date | null;
  /** Lúc tạo — đầu thanh khi epic chỉ có ngày kết thúc. */
  createdAt: Date;
  /** Có ngày nằm ngoài 2000–2100 (gõ nhầm năm) → bị bỏ, hiện chip cảnh báo. */
  dateIssue: boolean;
  goalId: string | null;
  assignee: RoadmapPerson | null;
  /** Người tạo / phụ trách / owner — epic "của mình" (useSpaceCanOn, quyền "Sửa việc của mình"). */
  reporterId?: string | null;
  assigneeId?: string | null;
  ownerId?: string | null;
  /** Cột chọn tay (null = tự xếp). */
  roadmapStage: RoadmapStage | null;
  roadmapRank: number | null;
}

export interface RoadmapItem {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  stage: WorkItemStage;
  type: { name: string; icon: string; color: string } | null;
  /** Epic cha (luôn là 1 epic đang có trên bảng). */
  parentId: string;
  sprintStatus: "PLANNING" | "ACTIVE" | "COMPLETED" | null;
  /** Ngày bắt đầu / kết thúc (hợp lệ) của sprint chứa việc — epic chưa có ngày thì dòng thời gian lấy theo đây. */
  sprintStart: Date | null;
  sprintEnd: Date | null;
  assignee: RoadmapPerson | null;
}

/** Release của space có ngày phát hành — mốc cờ trên dòng thời gian. */
export interface RoadmapRelease {
  id: string;
  name: string;
  status: ReleaseStatus;
  releaseDate: Date;
}

export interface RoadmapData {
  /** Bộ chọn sản phẩm: ALL_PRODUCTS_KEY / id sản phẩm / NO_PRODUCT_KEY. */
  productKey: string;
  /** Sản phẩm đang chọn (null = tất cả / chưa có sản phẩm). */
  product: RoadmapRef | null;
  /** Sản phẩm của các epic trong space (người xem đọc được), xếp theo tên. */
  products: RoadmapRef[];
  space: RoadmapSpace;
  epics: RoadmapEpic[];
  /** Việc con (US / Task / Bug…) của các epic trên bảng, kể cả việc chưa quyết định (không bao giờ có việc "Không làm"). */
  items: RoadmapItem[];
  /** Release có ngày phát hành của space, theo ngày. */
  releases: RoadmapRelease[];
  /** Goal của các epic (null = người xem không được xem Goals — OGS-267: chỉ CEO). */
  goals: TimelineGoal[] | null;
  canViewGoals: boolean;
  /** Dữ liệu vượt EPIC_CAP / ITEM_CAP → đã cắt bớt. */
  capped: boolean;
}

export interface RoadmapFilters {
  group: RoadmapGroup;
  /** userId | NO_ASSIGNEE — rỗng = không lọc. */
  assignees: string[];
  q: string;
  /** "Hiện việc đã xong": epic xong hiện ở cột "Đã xong", việc con xong hiện trong danh sách của thẻ. */
  showDone: boolean;
}

export const DEFAULT_ROADMAP_FILTERS: RoadmapFilters = {
  group: DEFAULT_ROADMAP_GROUP,
  assignees: [],
  q: "",
  showDone: false,
};

// ── Đầu ra của mô hình bảng (product-roadmap.ts) ──

export interface RoadmapProgress {
  /** Việc con đã quyết định làm. */
  total: number;
  done: number;
  inProgress: number;
  /** Việc con chưa quyết định (ở tab Discovery). */
  pending: number;
}

export interface RoadmapCard {
  epic: RoadmapEpic;
  /** Cột đang hiện (chọn tay hoặc tự xếp). */
  stage: RoadmapStage;
  reason: RoadmapStageReason;
  /** Việc con đã quyết định làm, đang làm → cần làm → xong. */
  children: RoadmapItem[];
  progress: RoadmapProgress;
  done: boolean;
}

export type RoadmapLaneKind = "goal" | "no-goal" | "all";

export interface RoadmapLane {
  key: string;
  kind: RoadmapLaneKind;
  title: string;
  goal: TimelineGoal | null;
  /** Thẻ theo cột, đã xếp thứ tự. */
  cells: Record<RoadmapStage, RoadmapCard[]>;
  /** Epic đã xong của hàng (chỉ khi bật "Hiện việc đã xong"). */
  done: RoadmapCard[];
  count: number;
}

export interface RoadmapTotals {
  epics: number;
  items: number;
  doneItems: number;
  /** Epic đã xong đang bị ẩn. */
  hiddenDoneEpics: number;
  perStage: Record<RoadmapStage, number>;
  doneEpics: number;
}

export interface RoadmapBoard {
  lanes: RoadmapLane[];
  totals: RoadmapTotals;
}
