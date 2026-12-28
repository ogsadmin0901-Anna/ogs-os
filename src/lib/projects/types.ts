// Dự án / chiến dịch nhỏ trong 1 space (owner 2026-11-05, thay mục Truyền thông): gom vài Epic thành 1 dự án — mỗi Epic là
// 1 nhóm việc (vd Trước / Trong / Sau sự kiện) — + chỉ tiêu số nhập tay. Việc vẫn là work item thường (Backlog, sprint,
// Calendar). Thiết kế: docs/superpowers/specs/2026-11-05-space-projects-design.md. Hợp đồng chung server ↔ giao diện.

import type { Ymd } from "@/lib/calendar-time";
import type { RecurrenceInput, RemindBefore } from "@/lib/recurrence/recurrence-model";
import type { QuickCreateExtraInput } from "@/lib/quick-create-extra";
import type { ProjectStatus } from "@/lib/projects/check-in";
import type { PlanStatus } from "@/lib/projects/plan";
import type { PlanItemState } from "@/lib/projects/plan-item";
import type { PlanSheet } from "@/lib/projects/plan-file";
import type { RepoRef } from "@/lib/projects/plan-repos";
import type { ProjectVisibility } from "@/lib/projects/project-visibility";
import type { ProjectIssuedFrom } from "@/lib/projects/project-tabs";

// Trạng thái dự án = trạng thái CHECK-IN (EXC-1401 — đổi quyết định cũ "không có trạng thái, có timeline ngày giờ rồi"): bộ mã
// của Goal, PIC check-in định kỳ (src/lib/projects/check-in.ts). Đã kết thúc hay chưa vẫn suy ra từ ngày (model.ts isProjectEnded)
// để sắp xếp. Tách riêng với trạng thái plan của Agent PO (planStatus).

// Tạo dự án trống — KHÔNG có mẫu (owner 2026-11-05: "tạo bình thường thôi không có mẫu gì hết"); Epic tạo trong dự án
// (danh sách hoặc Timeline của dự án) là Epic thường, vẫn hiện ở Timeline / Backlog chung của space.

export const PROJECT_TARGETS_MAX = 10;

export interface ProjectPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** Bot AI (có token agent) — ô chọn PIC / người làm xếp vào nhóm "Agent" riêng, dưới người thật. */
  isAgent?: boolean;
}

/** Plan do Agent PO (bot PIC) lên — src/lib/projects/plan.ts. */
export interface ProjectPlanInfo {
  /** null = dự án chưa có plan (người tự quản lý, hoặc Agent PO chưa nhận). */
  status: PlanStatus | null;
  /** Góp ý của admin lần "Yêu cầu sửa" gần nhất. */
  note: string | null;
  approvedBy: ProjectPerson | null;
  /** ISO, null = chưa duyệt. */
  approvedAt: string | null;
  /**
   * Người xem là người duyệt (PIC dự án / admin, người thật — isPlanReviewer): Duyệt / Góp ý / Bỏ / Khôi phục từng việc PO đề xuất,
   * "Nhờ PO đề xuất thêm / sửa".
   */
  canReview: boolean;
  /** Người xem cho Agent PO lên plan lại được (PIC / admin, người thật — isPlanReviewer), mọi trạng thái plan. */
  canReplan: boolean;
}

/** File plan (.xlsx) của dự án — 1 file / dự án; Agent PO đọc nội dung để lên plan. */
export interface ProjectPlanFileInfo {
  name: string;
  size: number;
  /** ISO. */
  uploadedAt: string;
  uploadedBy: ProjectPerson | null;
  sheets: PlanSheet[];
  url: string;
  /** Link Google Sheets đã lấy file (null = tải lên từ máy). */
  sourceUrl: string | null;
}

export interface ProjectProductRef {
  id: string;
  name: string;
}

/** 1 chỉ tiêu số tự đặt tên (vd "Người đăng ký" 300 người, "Doanh thu" 200.000.000 đ). actual = số thực tế nhập tay. */
export interface ProjectTarget {
  id: string;
  name: string;
  /** Đơn vị hiển thị sau số (vd "người", "đ", "lượt"); "" = không có. */
  unit: string;
  target: number;
  /** null = chưa nhập. */
  actual: number | null;
  /** Trạng thái chỉ tiêu (EXC-1828, mã Goal); PENDING = "Chưa cập nhật" (chưa chọn lần nào). */
  status: ProjectStatus;
  sortOrder: number;
}

export interface ProjectTaskType {
  id: string;
  name: string;
  icon: string;
  color: string;
}

/** Việc con (checklist) của 1 US / Task — chỉ để xem tiến độ trong danh sách dự án (sửa ở side panel). */
export interface ProjectSubtask {
  id: string;
  key: string;
  title: string;
  status: string;
  deadline: Ymd | null;
  assignee: ProjectPerson | null;
}

/** 1 việc (con trực tiếp của Epic nhóm — US / Task / Bug…). */
export interface ProjectTask {
  id: string;
  /** Mã việc, vd "EXC-312". */
  key: string;
  /** Mã hiển thị TASK-#### (OGS-35); null = chưa đánh số → hiện `key`. */
  taskCode?: string | null;
  title: string;
  /** Trạng thái work item (TODO | IN_PROGRESS | IN_REVIEW | DONE …). */
  status: string;
  deadline: Ymd | null;
  assignee: ProjectPerson | null;
  /** Người phụ trách (người thật) — avatar nhỏ cạnh PIC khi PIC là bot / khác người. */
  manager?: ProjectPerson | null;
  type: ProjectTaskType | null;
  /** Việc con theo thứ tự (owner 2026-11-05: "list US, task ra hết để xem process"). */
  subtasks: ProjectSubtask[];
  /** Người xem sửa được việc này (PIC, hạn, trạng thái): quyền "sửa việc của người khác", hoặc "việc của mình" + là người tạo / được giao. */
  canEdit: boolean;
  /** Repo đang dùng mà việc đã chọn (work_item.repoKeys; bỏ repo đã tắt / đã xoá) — Agent Dev mở đúng các repo này. */
  repos: RepoRef[];
  /** Đổi được repo của việc: canEdit, hoặc là người duyệt plan khi plan đang chờ duyệt (server kiểm lại ở updateWorkItemRepos). */
  canEditRepos: boolean;
  /** Việc đang "Cần người" (nhãn ai:can-nguoi): agent không làm / bị kẹt — người xử lý (lý do ở bình luận của bot). */
  needsHuman: boolean;
  /** Việc PO đề xuất: de-xuat | can-sua | da-duyet | da-bo; null = việc người tạo (src/lib/projects/plan-item.ts). */
  planState: PlanItemState | null;
  /** Góp ý của người duyệt lần "Góp ý" gần nhất (giữ để xem lại). */
  planNote: string | null;
  /** Cờ rủi ro + mô tả (EXC-1786) — chỉ hiện khi loại là Story / Task (RiskFlagBadge). */
  atRisk: boolean;
  riskNote: string | null;
  /** Đã vào làm (nhãn ai:spec-san-sang trở đi) — không Góp ý / Bỏ được nữa. Việc chờ duyệt / cần sửa PO gắn "Cần người" lúc lên plan: chưa. */
  started: boolean;
}

/** 1 nhóm việc của dự án = 1 Epic. */
export interface ProjectEpicGroup {
  /** id work item của Epic. */
  id: string;
  /** Mã Epic, vd "EXC-301". */
  key: string;
  /** Tên đầy đủ của Epic (như ở Backlog), vd "Trước sự kiện – Giải Arena Open 2026". */
  title: string;
  /** Tên hiển thị trong dự án: title bỏ đuôi " – <tên dự án>" nếu có (epic chuyển từ Truyền thông cũ — groupLabel ở src/lib/projects/model.ts). */
  label: string;
  status: string;
  sortOrder: number;
  done: number;
  total: number;
  tasks: ProjectTask[];
  /** Id chỉ tiêu của dự án mà epic này phục vụ (space_project_epic_target). */
  targetIds: string[];
  /** Epic PO đề xuất: de-xuat | can-sua | da-duyet | da-bo; null = Epic người tạo. */
  planState: PlanItemState | null;
  planNote: string | null;
}

/** Khách chính của dự án (OGS-35 PRJ-01) — khách gắn sớm nhất qua bảng nối OGS-61; `more` = số khách gắn thêm. */
export interface ProjectCustomerRef {
  id: string;
  name: string;
  /** Mã khách CUS### (null khi chưa có). */
  code: string | null;
  spaceId: string;
  more: number;
}

/** Mốc tiếp theo = mốc bàn giao gần nhất của Epic chưa đóng (OGS-35). */
export interface ProjectMilestoneRef {
  epicId: string;
  title: string;
  date: Ymd;
}

/** Việc cần làm tiếp theo trên thẻ dự án (OGS-274): 1 việc (kind "task") hoặc mốc bàn giao của Epic (kind "milestone"). */
export interface ProjectNextAction {
  kind: "task" | "milestone";
  /** Id việc / Epic. */
  id: string;
  title: string;
  /** Hạn (ngày GMT+7) của việc / ngày mốc bàn giao. */
  dueDate: Ymd;
  /** Đã qua hạn mà chưa xong. */
  overdue: boolean;
}

export type ProjectChannel = "DIRECT" | "PMAX";

export interface ProjectServiceCategoryRef {
  id: string;
  name: string;
}

/** Deal nguồn (deal đã bàn giao sang dự án — OGS-60). */
export interface ProjectSourceDeal {
  id: string;
  /** Mã DEAL### (null khi deal chưa có mã). */
  code: string | null;
  title: string;
  spaceId: string;
}

export interface ProjectSummary {
  id: string;
  spaceId: string;
  /** Mã dự án PRJ### (OGS-35); null = chưa đánh số (chưa chạy file SQL). */
  projectCode: string | null;
  /** Dự án nội bộ — không gắn khách. */
  isInternal: boolean;
  /** Khách chính; null = chưa gắn khách. */
  customer: ProjectCustomerRef | null;
  /** Việc chưa đóng (không Xong / Hủy) / chưa đóng mà quá hạn. */
  taskOpen: number;
  taskOverdue: number;
  nextMilestone: ProjectMilestoneRef | null;
  /**
   * Việc cần làm tiếp theo (OGS-274 — chỉ danh sách dự án): việc chưa xong có hạn sớm nhất người xem thấy (trễ đứng trước), không có
   * thì mốc bàn giao gần nhất; vắng / null = không có cả hai.
   */
  nextAction?: ProjectNextAction | null;
  name: string;
  /** Ai được xem (EXC-1788): PUBLIC = mọi thành viên space; PRIVATE = người liên quan (hiện biểu tượng khoá). */
  visibility: ProjectVisibility;
  startDate: Ymd | null;
  endDate: Ymd | null;
  /** PIC — người. */
  owner: ProjectPerson | null;
  /** Agent lên plan (Agent PO) — null = người tự quản lý dự án. */
  planner: ProjectPerson | null;
  product: ProjectProductRef | null;
  /** Dịch vụ của dự án (OGS-116 — lọc / nhóm ở danh sách); vắng / null = chưa gắn dịch vụ. */
  service?: ProjectServiceCategoryRef | null;
  groupCount: number;
  /** Id các epic xem được của dự án (chỉ danh sách dự án — Timeline nhóm theo dự án). */
  epicIds?: string[];
  /** Tiến độ theo task (OGS-35): taskDone / taskTotal, taskTotal = tổng việc − Hủy. */
  taskDone: number;
  taskTotal: number;
  targets: ProjectTarget[];
  /** Trạng thái plan do Agent PO lên (null = chưa có plan). */
  planStatus: PlanStatus | null;
  /** Trạng thái check-in (PENDING = chưa check-in). */
  status: ProjectStatus;
  /** ISO lúc check-in mới nhất; null = chưa check-in. */
  statusUpdatedAt: string | null;
  /** Số Epic + việc PO đề xuất đang chờ duyệt / cần sửa (viên trạng thái ở danh sách — planChipOf). */
  planPending: number;
  planNeedsChanges: number;
  /** Người xem sửa được dự án (thêm / bỏ epic, thêm việc) — PIC, người tạo, người tham gia hoặc Owner / Quản lý; để hiện nút, server vẫn kiểm. */
  canEdit: boolean;
  /** Người tạo dự án — luôn trong danh sách người tham gia (khoá nút gỡ ở hộp sửa). */
  createdById: string | null;
  /**
   * Id người tham gia (EXC-1788). Danh sách dự án: gồm cả PIC + người tạo (projectPeopleIds); trang 1 dự án: chỉ người đã lưu (hộp sửa
   * khoá PIC + người tạo riêng). Ô lọc "Tham gia" dùng participantIds, không dùng trường này.
   */
  memberIds: string[];
  /** Chỉ người tham gia đã lưu của dự án (EXC-1891) — ô lọc "Tham gia" ở danh sách; không tự gộp PIC / người tạo. */
  participantIds: string[];
}

export interface ProjectListData {
  spaceId: string;
  /** Người đang xem — nút "Của tôi" lọc dự án người này là PIC / người tạo / người tham gia (EXC-1758, 2026-11-27). */
  currentUserId: string;
  projects: ProjectSummary[];
  /** Tạo dự án ("issue.create" trong space). */
  canCreate: boolean;
  /** Nút "Áp mẫu quy trình" (OGS-131): chỉ space CRM (Clients) + quyền tạo việc. */
  canApplyTemplate?: boolean;
  /** Thành viên space (bỏ tài khoản hệ thống; bot AI đánh dấu isAgent, xếp cuối) — ô PIC chỉ lấy người (isAgent false). */
  members: ProjectPerson[];
  /** Người giao được ở ô Người làm trên dòng việc — như Timeline: members + ADMIN đang xem mà không là thành viên. */
  assignees: ProjectPerson[];
  products: ProjectProductRef[];
  /** Dịch vụ chọn được ở hộp "Tạo dự án" (OGS-35; [] khi không tạo được). */
  serviceCategories: ProjectServiceCategoryRef[];
  /** OGS-100: CEO / Admin hệ thống (quyền "ceo.view") → ô PIC mặc định "Tất cả"; người khác mặc định "Của tôi". */
  picAllByDefault?: boolean;
}

// ---------- Tab Check-in / Learnings / Discovery của trang dự án (EXC-1401) ----------

/** 1 dòng chỉ tiêu đổi số trong 1 lần check-in. */
export interface ProjectCheckInTargetItem {
  id: string;
  /** null = chỉ tiêu đã bị xoá (tên / đơn vị lấy theo bản chụp lúc check-in). */
  targetId: string | null;
  name: string;
  unit: string | null;
  before: number | null;
  after: number;
}

export interface ProjectCheckInItem {
  id: string;
  status: ProjectStatus;
  note: string | null;
  /** ISO. */
  createdAt: string;
  author: ProjectPerson;
  targets: ProjectCheckInTargetItem[];
}

/** 1 Learning của dự án — cùng dạng GoalNoteItem để dùng lại giao diện Learnings của Goal. */
export interface ProjectNoteItem {
  id: string;
  kind: "LEARNING";
  title: string;
  body: string | null;
  createdAt: Date;
  updatedAt: Date;
  author: ProjectPerson;
}

/** 1 mục Discovery đang gắn dự án (chỉ đọc). */
export interface ProjectDiscoveryItem {
  id: string;
  /** Mã việc, vd "EXC-1401" ("" khi chưa có số). */
  key: string;
  title: string;
  /** WorkItem.intake: PROPOSED | NEXT | LATER | ACCEPTED | DECLINED. */
  intake: string;
  /** Ưu tiên PO (Impact × Reach ÷ Effort); null = chưa chấm. */
  priority: number | null;
  impact: number | null;
  reach: number | null;
  effort: number | null;
  reporter: ProjectPerson | null;
  /** ISO. */
  createdAt: string;
}

// ---------- Check-in tuần + plan tuần sau (EXC-1758 — src/lib/projects/weekly-check-in-model.ts) ----------

/** 1 chỉ tiêu ở bước 1 / bước 4 của tuần đang check-in. */
export interface ProjectWeeklyTargetRow {
  targetId: string;
  name: string;
  unit: string;
  target: number;
  actual: number | null;
  /** "Đặt tuần này"; null = chưa có. */
  planned: number | null;
  /** Lấy từ plan tuần trước → chỉ xem. */
  plannedFromPlan: boolean;
  /** Số lúc bắt đầu tuần (tính "Đạt"). */
  actualBefore: number | null;
  /** Số ghi lại khi ô "Số thực tế mới" để trống (tuần đang chạy = số hiện tại; tuần đã qua = số đã lưu / số đầu tuần — EXC-1948). */
  fallbackAfter: number | null;
  /** Đã gửi tuần này: số mới đã ghi (null = chưa gửi). */
  actualAfter: number | null;
  /** Đã gửi tuần này: mức tăng tuần sau đã nhập (null = chưa gửi). */
  nextIncrease: number | null;
  /** Trạng thái hiện tại của chỉ tiêu (PENDING = "Chưa cập nhật"). */
  currentStatus: ProjectStatus;
  /** Trạng thái đã chọn ở check-in tuần này (điền sẵn khi sửa trong tuần); null = chưa chọn. */
  status: ProjectStatus | null;
}

/** 1 US / Task của dự án (con trực tiếp của Epic). */
export interface ProjectWeeklyTask {
  id: string;
  /** Mã việc, vd "EXC-312" ("" khi chưa có số). */
  key: string;
  title: string;
  /** "US", "Task", "Bug"… */
  typeLabel: string;
  done: boolean;
  /** Đang ở sprint tuần sau. */
  inNextSprint: boolean;
}

export interface ProjectWeeklySprintRef {
  id: string;
  name: string;
}

/** 1 dòng chỉ tiêu trong check-in tuần đã gửi (lịch sử). */
export interface ProjectWeeklyHistoryTarget {
  id: string;
  name: string;
  unit: string | null;
  planned: number | null;
  actualBefore: number | null;
  actualAfter: number | null;
  nextIncrease: number;
  /** Trạng thái chọn ở lần check-in này; null = không chọn (check-in cũ trước EXC-1828 cũng null). */
  status: ProjectStatus | null;
}

/** 1 check-in tuần đã gửi. */
export interface ProjectWeeklyCheckInItem {
  id: string;
  /** Thứ Hai của tuần. */
  weekStart: Ymd;
  /** Trạng thái dự án chọn lúc check-in; null = không đổi. */
  status: ProjectStatus | null;
  direction: string;
  /** ISO. */
  updatedAt: string;
  author: ProjectPerson;
  /** Người gửi gần nhất (gửi lại trong tuần ghi đè). */
  updatedBy: ProjectPerson | null;
  targets: ProjectWeeklyHistoryTarget[];
  planItems: { id: string; key: string; title: string; done: boolean }[];
  /** Learning ghi ở bước 3 (chữ). */
  learning: string | null;
  /** EXC-1948: ngày (giờ VN) gửi bổ sung khi check-in được tạo sau khi tuần đó đã hết; null = gửi trong tuần. */
  supplementedOn: Ymd | null;
  /** EXC-2042: tên các sprint trùng tuần, cách nhau dấu phẩy ("" = không có sprint). */
  sprintLabel: string;
}

/** 1 lựa chọn của ô "Tuần" (EXC-1948): tuần đang chạy + 4 tuần đã qua gần nhất (không trước tuần tạo dự án). */
export interface ProjectWeekOption {
  weekStart: Ymd;
  /** running = tuần đang chạy; sent / missing = tuần đã qua đã / chưa check-in. */
  state: "running" | "sent" | "missing";
  sent: boolean;
  /** EXC-2042: tên các sprint trùng tuần, cách nhau dấu phẩy ("" = không có sprint). */
  sprintLabel: string;
}

export interface ProjectWeeklyData {
  /** Tuần đang xem (mặc định tuần đang chạy, giờ VN). */
  weekStart: Ymd;
  nextWeekStart: Ymd;
  /** Tuần đang chạy hôm nay (EXC-1948). */
  runningWeekStart: Ymd;
  /** Tuần đang xem còn bổ sung / sửa được (trong 4 tuần gần nhất) — chưa xét quyền (canCheckIn). */
  writable: boolean;
  /** Lựa chọn ô "Tuần" (mới nhất trước). */
  weeks: ProjectWeekOption[];
  /** Check-in của tuần đang xem — null = "Chưa có". */
  current: ProjectWeeklyCheckInItem | null;
  /** Check-in các tuần trước tuần đang chạy (mới nhất trước). */
  history: ProjectWeeklyCheckInItem[];
  targets: ProjectWeeklyTargetRow[];
  /** Mọi sprint trùng tuần chứa việc của dự án, bắt đầu sớm trước (EXC-2034; rỗng = không có). */
  weekSprints: ProjectWeeklySprintRef[];
  /** Việc của dự án trong sprint tuần này (bước 2). */
  weekTasks: ProjectWeeklyTask[];
  /** Sprint tuần sau (null = chưa có → US ở Backlog; tuần đã qua luôn null — US không tự chuyển, G3 EXC-1948). */
  nextSprint: ProjectWeeklySprintRef | null;
  /** US / Task chưa xong của dự án chọn được cho tuần sau (+ việc đã chọn ở plan tuần này dù đã xong). */
  candidates: ProjectWeeklyTask[];
  /** Trạng thái dự án hiện tại (gợi ý sẵn ở bước 1). */
  projectStatus: ProjectStatus;
}

export interface SaveProjectWeeklyCheckInInput {
  projectId: string;
  /** Tuần đang check-in: tuần đang chạy hoặc 1 trong 4 tuần đã qua gần nhất (EXC-1948) — server kiểm lại. */
  weekStart: Ymd;
  /** null = không đổi trạng thái dự án. */
  status?: ProjectStatus | null;
  /** status (EXC-1828): trạng thái chỉ tiêu chọn ở bước 1; không gửi / null = giữ trạng thái đang có. */
  targets: { targetId: string; planned: number | null; actualAfter: number | null; nextIncrease: number; status?: ProjectStatus | null }[];
  learning?: string | null;
  direction: string;
  planItemIds: string[];
}

export interface SaveProjectWeeklyCheckInResult {
  id: string;
  /** Sprint tuần sau mà US đã được đưa vào; null = chưa có sprint (US ở Backlog). */
  nextSprint: ProjectWeeklySprintRef | null;
  /** Số US vừa đưa vào sprint tuần sau. */
  moved: number;
  /** Việc chưa đưa vào sprint được (mã + lý do). */
  failed: string[];
}

export interface ProjectActivityData {
  /** Check-in tuần + plan tuần sau (EXC-1758). */
  weekly: ProjectWeeklyData;
  /** Mới nhất trước. */
  checkIns: ProjectCheckInItem[];
  /** Mới nhất trước. */
  notes: ProjectNoteItem[];
  /** Đã sắp: "Cần quyết định" trước, ưu tiên giảm dần, mới nhất trước (discovery-tab.ts). */
  discovery: ProjectDiscoveryItem[];
  /** Check-in + thêm Learning: người sửa được dự án (PIC, người tạo, admin space). */
  canCheckIn: boolean;
  /** Sửa / xoá MỌI Learning ("Sửa việc của người khác" trong space — admin space). Tác giả luôn sửa / xoá được của mình. */
  canModerateNotes: boolean;
  currentUserId: string;
  /** Space có tab Discovery đề xuất US (không phải bảng Feedback) → hiện link "Mở Discovery của space". */
  hasSpaceDiscovery: boolean;
}

export interface CreateProjectCheckInInput {
  projectId: string;
  status: ProjectStatus;
  note?: string | null;
  /** Chỉ chỉ tiêu có nhập số mới (ô trống = không đổi). */
  targets?: { targetId: string; value: number }[];
}

/** Epic có sẵn trong space, chưa thuộc dự án nào — để "Thêm nhóm → chọn epic có sẵn". */
export interface AvailableEpic {
  id: string;
  key: string;
  title: string;
}

/** Thông tin kinh doanh của dự án (OGS-35 PRJ-01) — Tổng quan dự án. */
export interface ProjectBusinessInfo {
  sourceDeal: ProjectSourceDeal | null;
  serviceCategory: ProjectServiceCategoryRef | null;
  channel: ProjectChannel | null;
  goalKpi: string | null;
  /** Có deal nguồn → 4 trường dưới lấy từ deal lúc bàn giao (chỉ xem); không có deal → nhập trực tiếp. */
  nmvTarget: number | null;
  approvedBudget: number | null;
  budgetCurrency: string | null;
  measureFrom: Ymd | null;
  measureTo: Ymd | null;
  /** OGS-216 + OGS-170: dự án khách, người xem không có quyền xem tiền → NMV / ngân sách đã bị cắt ở máy chủ (hiện "Ẩn theo quyền"). */
  moneyHidden?: boolean;
}

/** Trường dự án sửa được ở hộp Tạo / Sửa (OGS-35). Thiếu = giữ nguyên. */
export interface ProjectBusinessInput {
  isInternal?: boolean;
  serviceCategoryId?: string | null;
  channel?: ProjectChannel | null;
  goalKpi?: string | null;
  /** 5 trường dưới chỉ nhận khi dự án KHÔNG có deal nguồn. */
  nmvTarget?: number | null;
  approvedBudget?: number | null;
  budgetCurrency?: string | null;
  measureFrom?: Ymd | null;
  measureTo?: Ymd | null;
}

export interface ProjectDetail extends ProjectSummary {
  business: ProjectBusinessInfo;
  /** OGS-216: dự án khách — PRJ cấp từ phụ lục ("annex") hoặc thẳng từ hợp đồng ("contract"); null = nội bộ / tạo theo cách cũ. */
  issuedFrom: ProjectIssuedFrom;
  /** Dịch vụ chọn được (danh mục Service Category đang dùng của các space CRM người xem thấy). */
  serviceCategories: ProjectServiceCategoryRef[];
  /** Người trong dự án để hiện (EXC-1788): PIC, người tạo, rồi người tham gia đã lưu (cũ trước) — khớp hộp "Sửa". */
  participants: ProjectPerson[];
  goalNote: string;
  /** "What we're doing" / "Why we're doing it" (EXC-1827) — null = chưa ghi. */
  whatWeDo: string | null;
  whyWeDo: string | null;
  plan: ProjectPlanInfo;
  planFile: ProjectPlanFileInfo | null;
  groups: ProjectEpicGroup[];
  /** Sửa dự án (tên, ngày, PIC, chỉ tiêu, nhóm, thêm việc). */
  canEdit: boolean;
  /** Đổi được PIC (dự án đã có plan → chỉ PIC hiện tại / admin). Server kiểm lại ở updateProject. */
  canChangeOwner: boolean;
  /** Xoá dự án (epic + việc vẫn giữ ở Backlog). */
  canDelete: boolean;
  /** Hiện nút "Đổi mã" (OGS-115) — Admin hệ thống và CEO V6.3 (OGS-374). Server kiểm lại ở changeProjectCode. */
  canChangeCode: boolean;
  members: ProjectPerson[];
  /** Người giao được ở ô Người làm trên dòng việc — như Timeline: members + ADMIN đang xem mà không là thành viên. */
  assignees: ProjectPerson[];
  /** Bot chọn được ở ô "Agent lên plan": thành viên space, token canPlan còn hạn. */
  planners: ProjectPerson[];
  products: ProjectProductRef[];
  /** Loại việc chọn được khi thêm việc (bỏ Epic, Subtask). */
  taskTypes: ProjectTaskType[];
  availableEpics: AvailableEpic[];
  /** Repo đang dùng (Users → Agent AI → Repo) — chọn cho từng việc; [] = chưa có repo nào (ẩn ô repo, không cảnh báo). */
  repoOptions: RepoRef[];
}

/** Epic + việc của 1 dự án mở ngay trên danh sách Projects (getProjectGroups) + đủ để thêm việc tại chỗ. */
export interface ProjectGroupsData {
  groups: ProjectEpicGroup[];
  /** Thêm việc vào epic (như canEdit của trang dự án). */
  canEdit: boolean;
  taskTypes: ProjectTaskType[];
  /** Epic có sẵn gắn được vào dự án ([] khi không sửa được). */
  availableEpics: AvailableEpic[];
  /** Như ProjectDetail.repoOptions. */
  repoOptions: RepoRef[];
}

// ---------- Đầu vào server action (src/actions/projects.ts) ----------

export interface CreateProjectInput extends ProjectBusinessInput {
  spaceId: string;
  name: string;
  startDate?: Ymd | null;
  endDate?: Ymd | null;
  ownerId?: string | null;
  productId?: string | null;
  goalNote?: string;
  /** Thiếu = Công khai. */
  visibility?: ProjectVisibility;
  /** Người tham gia — PIC + người tạo luôn được thêm. */
  memberIds?: string[];
}

export interface UpdateProjectInput extends ProjectBusinessInput {
  id: string;
  name?: string;
  startDate?: Ymd | null;
  endDate?: Ymd | null;
  ownerId?: string | null;
  /** Agent lên plan — chỉ chọn được khi dự án đã có chỉ tiêu; null = bỏ. */
  plannerId?: string | null;
  productId?: string | null;
  goalNote?: string;
  /** EXC-1827 — thiếu = giữ nguyên; rỗng / null = xoá. */
  whatWeDo?: string | null;
  whyWeDo?: string | null;
  /** Thiếu = giữ nguyên. */
  visibility?: ProjectVisibility;
  /** Danh sách mới (thay hết); thiếu = giữ nguyên. PIC + người tạo luôn được thêm. */
  memberIds?: string[];
}

export interface ProjectTargetInput {
  /** Có id = sửa dòng cũ (giữ số thực tế); không id = dòng mới. Dòng cũ không gửi lên = xoá. */
  id?: string;
  name: string;
  unit: string;
  target: number;
  /** Trạng thái chọn tay (EXC-1828). Không gửi / null = giữ trạng thái đang có (Agent lên plan không gửi trường này). */
  status?: ProjectStatus | null;
}

/** Tạo Epic mới trong dự án (danh sách hoặc Timeline của dự án). Tiêu đề giữ nguyên như người dùng gõ. */
export interface AddProjectGroupInput {
  projectId: string;
  title: string;
  /** Mặc định = sản phẩm của dự án. */
  productId?: string | null;
  assigneeId?: string | null;
  startDate?: Ymd | null;
  endDate?: Ymd | null;
}

/** Thêm việc ở dự án. Trường của mục "Thêm thông tin" (OGS-84) giống hộp Tạo nhanh (lib/quick-create-extra.ts), trừ Hạn (đã có ô riêng). */
export interface AddProjectTaskInput extends Partial<Omit<QuickCreateExtraInput, "deadline">> {
  projectId: string;
  epicId: string;
  title: string;
  typeId?: string | null;
  assigneeId?: string | null;
  deadline?: Ymd | null;
  /** OGS-335 — ô Lặp lại (cùng khối form "+ Tạo nhanh"). Có lặp mà chưa chọn hạn → hạn hôm nay 17:00. */
  recurrence?: RecurrenceInput;
  remindBefore?: RemindBefore;
}
