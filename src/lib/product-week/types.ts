// Calendar → tab "Theo sản phẩm" (?view=product&product=<id>&date=<ngày>) — owner 2026-10-27: "nhìn thấy tất cả công việc
// thuộc product đó trong timeline calendar, ai làm, process tới đâu, tổng quan product tuần đó đang làm gì".
// HỢP ĐỒNG dữ liệu server ↔ UI (THUẦN, dùng được ở client). Server: src/lib/product-week/load.ts + src/actions/product-week.ts.

import type { Ymd } from "@/lib/calendar-time";
import type { CalendarWorkItemType } from "@/lib/time-block-types";

export interface ProductWeekPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export type ProductWeekReason = "scheduled" | "deadline" | "sprint" | "done";

/** Lựa chọn "Tất cả sản phẩm" (owner 2026-11-03: lọc theo người xem họ làm gì ở MỌI sản phẩm) — ?product=all. */
export const ALL_PRODUCTS = "all";
export const ALL_PRODUCTS_LABEL = "Tất cả sản phẩm";

/** 1 việc thuộc sản phẩm trong tuần (work item hoặc subtask của work item thuộc sản phẩm). */
export interface ProductWeekTask {
  kind: "item" | "subtask";
  id: string;
  /** "APP-12" (subtask: mã theo space của việc cha). */
  key: string | null;
  title: string;
  status: string;
  type: CalendarWorkItemType | null;
  /** Subtask → việc cha. */
  parent: { id: string; key: string | null; title: string } | null;
  spaceId: string | null;
  /** Người làm (PIC). null = chưa giao. */
  assignee: ProductWeekPerson | null;
  deadline: Ymd | null;
  /** % 0..100 — như Công việc tuần (checklist = TB % subtask; không checklist = % tay; Done = 100). */
  progress: number;
  estimateMinutes: number | null;
  /** Phút đã xếp lịch TRONG tuần (mọi người). */
  weekMinutes: number;
  /** Vì sao có trong tuần. */
  reasons: ProductWeekReason[];
  /** Hạn chót đã qua mà chưa xong. */
  overdue: boolean;
  /** Sản phẩm của việc (của việc, không thì của việc cha) — để gắn nhãn khi xem "Tất cả sản phẩm". */
  product: { id: string; name: string } | null;
  /** Cờ rủi ro người đặt (EXC-1885) — chỉ việc, subtask không có; hiện khi là Story / Task (showsRiskFlag). */
  atRisk?: boolean;
  riskNote?: string | null;
}

/** 1 khối lịch trong tuần gắn việc thuộc sản phẩm (của bất kỳ ai, người xem được thấy). */
export interface ProductWeekBlock {
  id: string;
  userId: string;
  day: Ymd;
  /** Phút trong ngày (giờ VN). */
  startMin: number;
  endMin: number;
  title: string;
  /** Việc gắn khối (subtask ưu tiên). null = SỰ KIỆN của sản phẩm (tự do gắn sản phẩm — src/lib/time-block-product.ts). */
  task: { kind: "item" | "subtask"; id: string } | null;
  /** Người tham gia (không gồm chủ lịch `userId`). */
  attendees: ProductWeekPerson[];
}

export interface ProductWeekSummary {
  tasks: number;
  done: number;
  overdue: number;
  /** TB % các đơn vị (subtask có việc cha trong danh sách không tính lại) — null khi không có việc. */
  avgProgress: number | null;
  /** Tổng phút đã xếp lịch trong tuần. */
  scheduledMinutes: number;
}

/** Goal của 1 sprint dành cho sản phẩm (src/lib/sprint-product-goals.ts) — sprint có ngày trùng tuần đang xem. */
export interface ProductWeekSprintGoal {
  sprintId: string;
  sprintName: string;
  spaceId: string;
  spaceName: string;
  /** PLANNING · ACTIVE · COMPLETED. */
  status: string;
  startDate: Ymd;
  endDate: Ymd;
  /** "" = sprint (của space đang làm sản phẩm) chưa đặt goal cho sản phẩm → người có quyền thêm ngay. */
  goal: string;
  /** Người xem có "sprint.manage" ở space của sprint → sửa goal tại chỗ (setSprintProductGoal). */
  canEdit: boolean;
}

export interface ProductWeekView {
  product: { id: string; name: string } | null;
  /** Mọi sản phẩm (chọn sản phẩm). */
  products: { id: string; name: string }[];
  weekStart: Ymd;
  /** 7 ngày T2 → CN. */
  days: Ymd[];
  today: Ymd;
  /** Người có việc / khối trong tuần của sản phẩm (sắp tên); "unassigned" không nằm đây. */
  people: ProductWeekPerson[];
  tasks: ProductWeekTask[];
  blocks: ProductWeekBlock[];
  summary: ProductWeekSummary;
  /** Goal sprint của sản phẩm trong tuần (sprint bắt đầu sớm nhất trước) — space người xem truy cập được, không CRM.
   *  "Tất cả sản phẩm" → rỗng. */
  sprintGoals: ProductWeekSprintGoal[];
}
