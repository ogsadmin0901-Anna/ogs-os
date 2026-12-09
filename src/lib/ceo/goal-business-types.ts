// Kiểu dữ liệu tab Mục tiêu kinh doanh (OGS-78) dùng chung server ↔ client. File THƯỜNG (không "use server", không db).

import type { Ymd } from "@/lib/calendar-time";
import type { Attainment, BizDirection, BizOutcome, BizSource, BizUnit, DecisionStatus } from "@/lib/ceo/goal-business-model";

export interface BizPerson {
  id: string;
  name: string;
}

/** 1 mục tiêu kinh doanh đã tính sẵn kết quả / chênh lệch / % đạt (theo quyền của người xem). */
export interface BizGoalView {
  id: string;
  title: string;
  unit: BizUnit | null;
  direction: BizDirection;
  source: BizSource;
  periodStart: Ymd | null;
  periodEnd: Ymd | null;
  /** Mốc = Ngày mục tiêu (endDate) sẵn có của Goal. */
  milestone: Ymd | null;
  owner: BizPerson | null;
  /** Mức cần đạt; null = chưa đặt HOẶC bị ẩn (moneyHidden). */
  target: number | null;
  outcome: BizOutcome;
  /** null = không có kết quả / mức → không hiện chênh lệch, %, không tính là đạt. */
  attainment: Attainment | null;
  /** Mục tiêu VND, người xem không có finance.view → không có số tiền nào trong dữ liệu. */
  moneyHidden: boolean;
  /** ISO: thời điểm tính số (nguồn tự động) hoặc lần sửa mục tiêu gần nhất. */
  updatedAt: string;
  updatedIsComputed: boolean;
}

export interface BizDecisionView {
  id: string;
  title: string;
  reason: string | null;
  dueDate: Ymd | null;
  overdue: boolean;
  status: DecisionStatus;
  decider: BizPerson | null;
  goal: { id: string; title: string };
}

export interface BizTabData {
  goals: BizGoalView[];
  cards: {
    revenue: BizGoalView | null;
    nmvDirect: BizGoalView | null;
    nmvPmax: BizGoalView | null;
    cost: BizGoalView | null;
  };
  decisions: BizDecisionView[];
  /** Mục tiêu kinh doanh chưa có người sở hữu (cảnh báo ở khối Việc cần quyết). */
  ownerless: { id: string; title: string }[];
  canViewMoney: boolean;
}

export interface BizProjectOption {
  id: string;
  name: string;
  code: string | null;
  spaceId: string;
  spaceName: string;
}

/** Giá trị form "Mục tiêu kinh doanh" (form tạo goal + hộp sửa ở trang chi tiết). Số nhập là chuỗi để giữ ô trống. */
export interface BizFormValue {
  isBusiness: boolean;
  unit: BizUnit | "";
  direction: BizDirection;
  target: string;
  /** Mức đang lưu bị ẩn (VND, không có finance.view) → không gửi mức, máy chủ giữ mức cũ. */
  targetHidden: boolean;
  periodStart: string;
  periodEnd: string;
  source: BizSource;
  projectIds: string[];
}

/** Quyền + danh mục cho form (chỉ nạp khi người xem có "Xem Tổng quan CEO"). */
export interface BizFormContext {
  canEditBusiness: boolean;
  canViewMoney: boolean;
  projectOptions: BizProjectOption[];
}

/** Phần "Mục tiêu kinh doanh" ở trang chi tiết goal. */
export interface GoalBizPanelData extends BizFormContext {
  /** null = goal chưa bật cờ. */
  view: BizGoalView | null;
  form: BizFormValue;
  linkedProjects: BizProjectOption[];
  hiddenProjectCount: number;
}
