import { addDays, dayOfWeek, vnToday, type Ymd } from "@/lib/calendar-time";
import { quickCreateDeadlineInput } from "@/lib/quick-create-extra";
import { quickCreateDescription } from "@/lib/quick-create/quick-create-model";
import { fromVnLocalInput } from "@/lib/vn-datetime-input";
import { CLIENT_KEY, canonicalSpaceKey, customerIdOfKey } from "@/lib/my-work-space-model";
import { WAITING_NAME_MAX, WAITING_WHAT_MAX, waitingInputOf, type WaitingInput } from "@/lib/work-waiting-model";
import { TASK_AREA_MSG, type WorkAreaValue } from "@/lib/tasks/task-area-model";
import { PRIVATE_ASSIGNEE_MSG } from "@/lib/private-work-model";
import { TASK_APPROVAL_MSG } from "@/lib/task-approval-model";
import { BULK_ASSIGN_MAX, TASK_BATCH_MSG } from "@/lib/tasks/task-batch-model";

// OGS-369 — form "Tạo việc" dùng chung mọi nơi (Create Studio V3 · US3, mapping OGS-366 6.3 Anna chốt 28/12). Luật THUẦN của form: 5 chip
// Không gian, tự điền theo nơi mở, đổi Không gian xoá liên kết không còn hợp (v3: giữ khách khi có ngữ cảnh khách), Riêng tư khoá người nhận, mặc định (PIC = tôi, P2, To-do), lỗi từng
// ô, dữ liệu gửi máy chủ. Máy chủ kiểm lại hết (src/actions/task-studio.ts → create-task-core.ts). Test: task-studio-model.test.ts.

// ---------- Không gian ----------

/**
 * Chip "General" (OGS-355 — mockup cũ ghi "Others", Anna đổi tên 29/12): Không gian GENERAL, lưu ở space General (mã GEN). Nằm sau cờ
 * CREATE_STUDIO_TASK_OTHERS (tên cờ giữ nguyên, mặc định bật từ OGS-384; =0 để tắt) — máy chủ chỉ đưa General vào danh sách khi cờ bật.
 */
export const GENERAL_AREA = "GENERAL" as const satisfies WorkAreaValue;
export type StudioArea = WorkAreaValue;
/** Thứ tự 5 chip theo mockup: Khách hàng / Tài chính / Nhân sự / OS / General. */
export const STUDIO_AREA_ORDER: readonly StudioArea[] = ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", GENERAL_AREA];

export interface StudioAreaChoice {
  area: StudioArea;
  spaces: readonly { id: string }[];
}

/**
 * Chip Không gian hiện trên form: chỉ Không gian người dùng được tạo việc (máy chủ đã lọc theo vai trò + nơi lưu — areasForActor), xếp
 * theo thứ tự mockup; General chỉ khi cờ bật.
 */
export function studioAreaChips<T extends { area: string }>(areas: readonly T[], othersOn: boolean): T[] {
  const rank = (a: string) => {
    const i = (STUDIO_AREA_ORDER as readonly string[]).indexOf(a);
    return i < 0 ? STUDIO_AREA_ORDER.length : i;
  };
  return areas.filter((a) => a.area !== GENERAL_AREA || othersOn).sort((a, b) => rank(a.area) - rank(b.area));
}

// ---------- Giá trị chọn ----------

export const STUDIO_PRIORITIES = ["P1", "P2", "P3"] as const;
export type StudioPriority = (typeof STUDIO_PRIORITIES)[number];
/** P1 = Cao, P2 = Trung bình (mặc định), P3 = Thấp. */
export const PRIORITY_OF: Readonly<Record<StudioPriority, "HIGH" | "MEDIUM" | "LOW">> = { P1: "HIGH", P2: "MEDIUM", P3: "LOW" };

/** Trạng thái tạo được từ form: To-do (mặc định) / Đang làm (Kanban mở từ cột Đang làm — PIC luôn có). */
export const STUDIO_STATUSES = ["TODO", "IN_PROGRESS"] as const;
export type StudioStatus = (typeof STUDIO_STATUSES)[number];

/** Kanban: mở form từ cột nào → trạng thái của cột đó nếu hợp lệ khi tạo; cột khác (Chờ duyệt, Đang chờ, Xong…) → To-do. */
export function initialStudioStatus(status: string | null | undefined): StudioStatus {
  return (STUDIO_STATUSES as readonly string[]).includes(status ?? "") ? (status as StudioStatus) : "TODO";
}

/**
 * Kiểu giao: Việc chung (1 TASK, 1 PIC chính, người nhận còn lại phối hợp, Done chung) · Giao đồng loạt (OGS-370 — N TASK cùng 1 đợt,
 * mỗi người nhận là PIC việc của mình, Done độc lập).
 */
export const ASSIGN_MODES = ["single", "bulk"] as const;
export type AssignMode = (typeof ASSIGN_MODES)[number];
/** OGS-370 đã làm → chip Giao đồng loạt mở (Riêng tư vẫn khoá). */
export const BULK_ASSIGN_READY = true;

/** Luồng duyệt: theo quy tắc OS (không chọn Người duyệt) / Manager → CEO (chọn Người duyệt — duyệt 2 cấp OGS-172). */
export const APPROVAL_FLOWS = ["os", "managerCeo"] as const;
export type ApprovalFlow = (typeof APPROVAL_FLOWS)[number];

export const STUDIO_REPEATS = ["none", "daily", "weekly", "monthly"] as const;
export type StudioRepeat = (typeof STUDIO_REPEATS)[number];

/** Nhắc trước so với Deadline gốc (có giờ hạn thì theo giờ hạn): Không nhắc / 30 phút / 1 ngày. */
export const STUDIO_REMINDS = ["none", "30m", "1d"] as const;
export type StudioRemind = (typeof STUDIO_REMINDS)[number];

// ---------- Bản nháp ----------

export interface StudioWaiting {
  userId: string | null;
  name: string;
  what: string;
  followUpDate: string;
}

export const EMPTY_STUDIO_WAITING: StudioWaiting = { userId: null, name: "", what: "", followUpDate: "" };

export interface TaskStudioDraft {
  title: string;
  area: StudioArea | "";
  spaceId: string;
  customerId: string;
  brandId: string;
  projectId: string;
  serviceId: string;
  assignMode: AssignMode;
  /** Người nhận (chọn nhiều) — PIC chính nằm trong đây; người còn lại thành Người phối hợp. */
  recipientIds: string[];
  picId: string;
  priority: StudioPriority;
  /** Ngày làm "YYYY-MM-DD" (trống = backlog). */
  startDate: string;
  /** Deadline gốc "YYYY-MM-DD" + giờ hạn "HH:mm" (OGS-354). KHÔNG đổi theo Ngày làm. */
  deadline: string;
  deadlineTime: string;
  description: string;
  inputLink: string;
  status: StudioStatus;
  isPrivate: boolean;
  // Phối hợp & phê duyệt
  collaboratorIds: string[];
  approvalFlow: ApprovalFlow;
  reviewerId: string;
  resultLink: string;
  // Lặp lại & nhắc việc
  repeat: StudioRepeat;
  remindBefore: StudioRemind;
  /** Nhắc ai: "" = PIC. */
  remindUserId: string;
  /** Nhắc lúc (GMT+7) "YYYY-MM-DDTHH:mm" — chọn tay thì thắng Nhắc trước. */
  remindAt: string;
  // Đang chờ & follow-up
  waiting: StudioWaiting;
}

/** Nơi mở form — quyết crumb + phần tự điền (spec mục 5.4 OGS-366). */
export const TASK_STUDIO_SOURCES = [
  "myWork",
  "quickCreate",
  "clientStudio",
  "project",
  "calendar",
  "kanban",
  "dashboard",
  "finance",
  "people",
  "os",
  "chat",
  "ceoAlert",
] as const;
export type TaskStudioSource = (typeof TASK_STUDIO_SOURCES)[number];

/** Phần tự điền theo nơi mở. Mọi ô đều tuỳ chọn; máy chủ kiểm lại. */
export interface TaskStudioContext {
  source: TaskStudioSource;
  area?: StudioArea | null;
  spaceId?: string | null;
  customerId?: string | null;
  brandId?: string | null;
  projectId?: string | null;
  serviceId?: string | null;
  /** Lịch: ngày đang chọn → Ngày làm. */
  startDate?: string | null;
  /** Lịch tuần W14 xếp việc theo hạn → điền cả Deadline gốc để việc hiện ngay trong ô (OGS-350). */
  deadline?: string | null;
  /** Kanban: trạng thái của cột. */
  status?: string | null;
  /** Danh sách (Backlog): sprint của mục đang bấm "+ Tạo việc" — chỉ gửi khi việc vẫn lưu đúng space nơi mở. */
  sprintId?: string | null;
  /** Lộ trình: Epic cha (việc thêm dưới 1 Epic) — chỉ gửi khi việc vẫn lưu đúng space nơi mở. */
  parentId?: string | null;
  /** Kế hoạch dự án: nhóm việc (Epic) của dự án — chỉ gửi khi Project trên form vẫn là dự án nơi mở. */
  epicId?: string | null;
  /** Tên chỗ việc sẽ vào (sprint / Epic / nhóm việc) — hiện 1 dòng "Vị trí: …" trên form. */
  placeLabel?: string | null;
  title?: string | null;
  /** Mô tả HTML (Giao việc từ tin chat, cảnh báo CEO). */
  description?: string | null;
  /** PIC gợi ý (cảnh báo CEO) — chỉ dùng khi người đó có trong danh sách người nhận của nơi lưu. */
  assigneeId?: string | null;
}

/**
 * OGS-369 v3 (Anna 29/12): form mở từ nơi có ngữ cảnh 1 khách (Client Studio, Client 360, tab Công việc của khách, Project của khách — nơi
 * mở truyền `customerId`) → việc giữ gắn khách (và nhãn) ở MỌI Không gian; Không gian khác Khách hàng: Client / Brand tuỳ chọn, bỏ gắn được.
 */
export function studioHasCustomerContext(ctx: Pick<TaskStudioContext, "customerId"> | null | undefined): boolean {
  return !!ctx?.customerId;
}

/** Không gian chọn sẵn: theo nơi mở → Không gian chứa space nơi mở → chip đầu tiên. Không gian không có nơi lưu không được chọn sẵn. */
function initialArea(areas: readonly StudioAreaChoice[], ctx: TaskStudioContext): StudioArea | "" {
  const usable = areas.filter((a) => a.spaces.length > 0);
  if (ctx.area && usable.some((a) => a.area === ctx.area)) return ctx.area;
  if (ctx.spaceId) {
    const bySpace = usable.find((a) => a.spaces.some((s) => s.id === ctx.spaceId));
    if (bySpace) return bySpace.area;
  }
  return usable[0]?.area ?? "";
}

const autoSpace = (spaces: readonly { id: string }[] | undefined, wanted?: string | null) =>
  spaces?.some((s) => s.id === wanted) ? (wanted as string) : spaces?.length === 1 ? spaces[0].id : "";

/**
 * Bản nháp khi mở form (AC4): PIC = tôi (hoặc PIC gợi ý), P2, To-do (Kanban = cột nếu hợp lệ), Riêng tư tắt, Việc chung, các khối nâng cao
 * trống. Dự án / Dịch vụ chỉ điền khi Không gian = Khách hàng; dự án nội bộ (trang Project ở OS) giữ ở OS. Khách / Nhãn: Khách hàng → điền
 * khi có nơi lưu; Không gian khác → điền theo ngữ cảnh khách (v3, tuỳ chọn).
 */
export function initialStudioDraft(areas: readonly StudioAreaChoice[], ctx: TaskStudioContext, viewerId: string): TaskStudioDraft {
  const area = initialArea(areas, ctx);
  const spaces = areas.find((a) => a.area === area)?.spaces;
  const spaceId = autoSpace(spaces, ctx.spaceId);
  const clients = area === "CLIENTS" && !!spaceId;
  const customerId = clients || (!!area && area !== "CLIENTS") ? (ctx.customerId ?? "") : "";
  const pic = ctx.assigneeId || viewerId;
  return {
    title: ctx.title ?? "",
    area,
    spaceId,
    customerId,
    brandId: customerId ? (ctx.brandId ?? "") : "",
    // Dự án nội bộ chỉ giữ khi nơi lưu đúng space của dự án (hộp chỉ có space OGS OS — dự án space khác tạo ở trang dự án).
    projectId: (clients && customerId) || (area === "INTERNAL" && spaceId && (!ctx.spaceId || ctx.spaceId === spaceId)) ? (ctx.projectId ?? "") : "",
    serviceId: clients && customerId ? (ctx.serviceId ?? "") : "",
    assignMode: "single",
    recipientIds: pic ? [pic] : [],
    picId: pic,
    priority: "P2",
    startDate: ctx.startDate ?? "",
    deadline: ctx.deadline ?? "",
    deadlineTime: "",
    description: ctx.description ?? "",
    inputLink: "",
    status: initialStudioStatus(ctx.status),
    isPrivate: false,
    collaboratorIds: [],
    approvalFlow: "os",
    reviewerId: "",
    resultLink: "",
    repeat: "none",
    remindBefore: "none",
    remindUserId: "",
    remindAt: "",
    waiting: { ...EMPTY_STUDIO_WAITING },
  };
}

/**
 * My Work: ô lọc Không gian đang chọn → Không gian tự điền (khách đang lọc → Khách hàng + khách). Chưa lọc → OS (như form Việc mới cũ).
 */
export function studioContextOfPlanKey(key: string | null | undefined): Pick<TaskStudioContext, "area" | "customerId"> {
  if (!key) return { area: "INTERNAL" };
  const customerId = customerIdOfKey(key);
  if (customerId) return { area: "CLIENTS", customerId };
  switch (canonicalSpaceKey(key)) {
    case CLIENT_KEY:
      return { area: "CLIENTS" };
    case "finance_legal":
      return { area: "FINANCE" };
    case "people":
      return { area: "PEOPLE" };
    case "general":
      return { area: "GENERAL" };
    default:
      return { area: "INTERNAL" };
  }
}

/**
 * Nút "+ Tạo nhanh" trên thanh trên: trang đang mở → nơi mở (crumb) + Không gian / nơi lưu tự điền. Tài chính → Tài chính, Nhân sự → Nhân sự,
 * trang của 1 space → space đó (Không gian suy theo space), trang khác → không điền.
 */
export function studioContextOfPath(pathname: string | null | undefined): Pick<TaskStudioContext, "source" | "area" | "spaceId"> {
  const path = (pathname ?? "").split(/[?#]/)[0];
  const space = /^\/spaces\/([^/]+)(?:\/([^/]+))?/.exec(path);
  if (space) {
    const spaceId = decodeURIComponent(space[1]);
    const tab = space[2] ?? "";
    if (tab === "customers" || tab === "clients") return { source: "clientStudio", spaceId };
    if (tab === "projects") return { source: "project", spaceId };
    if (tab === "board" || tab === "backlog" || tab === "timeline") return { source: "kanban", spaceId };
    return { source: "os", spaceId };
  }
  const top = path.split("/")[1] ?? "";
  if (top === "finance") return { source: "finance", area: "FINANCE" };
  if (top === "hr") return { source: "people", area: "PEOPLE" };
  if (top === "my-work") return { source: "myWork" };
  if (top === "calendar") return { source: "calendar" };
  if (top === "projects") return { source: "project" };
  if (top === "" || top === "ceo" || top === "overview") return { source: "dashboard" };
  return { source: "quickCreate" };
}

// ---------- Đổi lựa chọn ----------

/**
 * Đổi Không gian (AC2, sửa v3): luôn xoá Dự án, Dịch vụ. Khách + Nhãn: GIỮ khi form có ngữ cảnh khách (`keepCustomer` — sang Không gian
 * khác thành ô tuỳ chọn, về lại Khách hàng dùng tiếp, Nhãn lại bắt buộc), không có ngữ cảnh → xoá. Nơi lưu: space nơi mở (`spaceId`) nếu
 * thuộc Không gian mới, không thì tự chọn khi Không gian chỉ có 1. Các ô khác giữ nguyên.
 */
export function withStudioArea(
  draft: TaskStudioDraft,
  area: StudioArea,
  areas: readonly StudioAreaChoice[],
  opts: { keepCustomer?: boolean; spaceId?: string | null } = {},
): TaskStudioDraft {
  if (area === draft.area) return draft;
  const spaces = areas.find((a) => a.area === area)?.spaces;
  const keep = !!opts.keepCustomer && !!draft.customerId;
  return {
    ...draft,
    area,
    spaceId: autoSpace(spaces, opts.spaceId),
    customerId: keep ? draft.customerId : "",
    brandId: keep ? draft.brandId : "",
    projectId: "",
    serviceId: "",
  };
}

/** Đổi Khách: xoá Nhãn, Dự án, Dịch vụ. */
export function withStudioCustomer(draft: TaskStudioDraft, customerId: string): TaskStudioDraft {
  if (customerId === draft.customerId) return draft;
  return { ...draft, customerId, brandId: "", projectId: "", serviceId: "" };
}

/**
 * Riêng tư (AC6): bật → chỉ còn người tạo (Người nhận = PIC = tôi), bỏ Người phối hợp, về Việc chung (tắt Giao đồng loạt). Tắt → mở lại
 * bộ chọn người (giữ người tạo).
 */
export function withStudioPrivate(draft: TaskStudioDraft, on: boolean, viewerId: string): TaskStudioDraft {
  if (!on) return { ...draft, isPrivate: false };
  // OGS-369 (review): bỏ luôn Người duyệt (luồng duyệt về "Theo quy tắc OS") và Nhắc ai về PIC — người khác không nhận duyệt / nhắc của
  // việc chỉ người tạo thấy.
  return {
    ...draft,
    isPrivate: true,
    recipientIds: [viewerId],
    picId: viewerId,
    collaboratorIds: [],
    assignMode: "single",
    approvalFlow: "os",
    reviewerId: "",
    remindUserId: "",
  };
}

/**
 * Đổi Người nhận: PIC phải nằm trong người nhận. PIC bị bỏ → còn đúng 1 người nhận thì người đó là PIC; còn nhiều người → để trống, người
 * giao phải chọn lại PIC chính (OGS-370 AC2 — Việc chung bắt buộc chọn PIC, thiếu thì báo ngay tại ô). Riêng tư → không đổi.
 */
export function withStudioRecipients(draft: TaskStudioDraft, ids: readonly string[]): TaskStudioDraft {
  if (draft.isPrivate) return draft;
  const recipientIds = [...new Set(ids)];
  const picId = recipientIds.includes(draft.picId) ? draft.picId : recipientIds.length === 1 ? recipientIds[0] : "";
  return { ...draft, recipientIds, picId };
}

/**
 * OGS-370 — đổi kiểu giao. Riêng tư → luôn Việc chung (chỉ "Tôi"). Giao đồng loạt không có PIC chung / Người phối hợp chung (ẩn 2 ô) — giữ
 * nguyên trong bản nháp để quay về Việc chung không mất lựa chọn; dữ liệu gửi bỏ 2 ô này (studioSubmission).
 */
export function withStudioAssignMode(draft: TaskStudioDraft, mode: AssignMode): TaskStudioDraft {
  if (mode === draft.assignMode || (mode === "bulk" && draft.isPrivate)) return draft;
  return { ...draft, assignMode: mode };
}

/**
 * OGS-370 — "Chọn cả team": thêm người của 1 phòng ban (sơ đồ tổ chức HR) vào người nhận, chỉ người có trong danh sách giao được của nơi lưu.
 * Người đã chọn giữ nguyên.
 */
export function withStudioTeam(draft: TaskStudioDraft, teamUserIds: readonly string[], assignable: ReadonlySet<string>): TaskStudioDraft {
  const add = teamUserIds.filter((id) => assignable.has(id) && !draft.recipientIds.includes(id));
  return add.length ? withStudioRecipients(draft, [...draft.recipientIds, ...add]) : draft;
}

/** Bỏ 1 người nhận (nút x trên chip). */
export function withoutStudioRecipient(draft: TaskStudioDraft, id: string): TaskStudioDraft {
  return withStudioRecipients(draft, draft.recipientIds.filter((x) => x !== id));
}

/** Chọn PIC chính: PIC luôn là 1 người nhận (chưa có thì thêm vào). */
export function withStudioPic(draft: TaskStudioDraft, picId: string): TaskStudioDraft {
  if (draft.isPrivate) return draft;
  const recipientIds = picId && !draft.recipientIds.includes(picId) ? [...draft.recipientIds, picId] : draft.recipientIds;
  return { ...draft, picId, recipientIds };
}

/** Dời Ngày làm (AC5, kể cả chip Hôm nay / Mai): chỉ đổi Ngày làm — Deadline gốc giữ nguyên. */
export function withStudioStartDate(draft: TaskStudioDraft, startDate: string): TaskStudioDraft {
  return { ...draft, startDate };
}

export type StudioQuickDay = "today" | "tomorrow";
/** Chip Hôm nay / Mai dưới ô Ngày làm (giờ Việt Nam). */
export function studioQuickDay(key: StudioQuickDay, now: Date = new Date()): Ymd {
  const today = vnToday(now);
  return key === "tomorrow" ? addDays(today, 1) : today;
}

/**
 * Danh sách người của nơi lưu vừa nạp: bỏ người nhận / người phối hợp / người duyệt / người được nhắc không còn trong danh sách; PIC bị bỏ →
 * người nhận đầu tiên, không còn ai → tôi (nếu có trong danh sách).
 */
export function pruneStudioPeople(draft: TaskStudioDraft, allowed: ReadonlySet<string>, viewerId: string): TaskStudioDraft {
  const recipientIds = draft.recipientIds.filter((id) => allowed.has(id));
  if (recipientIds.length === 0 && allowed.has(viewerId)) recipientIds.push(viewerId);
  const picId = recipientIds.includes(draft.picId) ? draft.picId : (recipientIds[0] ?? "");
  const collaboratorIds = draft.collaboratorIds.filter((id) => allowed.has(id));
  const reviewerId = allowed.has(draft.reviewerId) ? draft.reviewerId : "";
  const remindUserId = allowed.has(draft.remindUserId) ? draft.remindUserId : "";
  const same =
    picId === draft.picId &&
    reviewerId === draft.reviewerId &&
    remindUserId === draft.remindUserId &&
    recipientIds.length === draft.recipientIds.length &&
    collaboratorIds.length === draft.collaboratorIds.length;
  return same ? draft : { ...draft, recipientIds, picId, collaboratorIds, reviewerId, remindUserId };
}

// ---------- Chế độ form ----------

/** Tạo nhanh = chỉ khối "Thông tin công việc"; Đầy đủ = thêm 3 khối thu gọn. */
export type StudioFormMode = "quick" | "full";

// ---------- Lỗi từng ô ----------

export type StudioField =
  | "title"
  | "area"
  | "customer"
  | "brand"
  | "recipients"
  | "pic"
  | "deadlineTime"
  | "inputLink"
  | "reviewer"
  | "resultLink"
  | "remindAt"
  | "waiting";

export type StudioErrorCode =
  | "titleRequired"
  | "areaRequired"
  | "noSpace"
  | "customerRequired"
  | "brandRequired"
  | "recipientsRequired"
  | "picRequired"
  | "privateOnlyMe"
  | "deadlineTimeNeedsDate"
  | "linkInvalid"
  | "reviewerRequired"
  | "reviewerIsPic"
  | "privateNoReviewer"
  | "remindAtInvalid"
  | "waitingTooLong"
  | "bulkTooMany"
  | "reviewerIsRecipient";

/** Thứ tự ô trên form — focus ô lỗi đầu tiên. */
export const STUDIO_FIELD_ORDER: readonly StudioField[] = [
  "title",
  "area",
  "customer",
  "brand",
  "recipients",
  "pic",
  "deadlineTime",
  "inputLink",
  "reviewer",
  "resultLink",
  "remindAt",
  "waiting",
];

/** Khối chứa ô (lỗi ở khối thu gọn → chuyển Đầy đủ + mở khối). */
export const STUDIO_FIELD_SECTION: Readonly<Record<StudioField, "main" | "collab" | "repeat" | "waiting">> = {
  title: "main",
  area: "main",
  customer: "main",
  brand: "main",
  recipients: "main",
  pic: "main",
  deadlineTime: "main",
  inputLink: "main",
  reviewer: "collab",
  resultLink: "collab",
  remindAt: "repeat",
  waiting: "waiting",
};

const HTTP_LINK = /^https?:\/\/\S+$/i;
const linkBad = (v: string) => !!v.trim() && !HTTP_LINK.test(v.trim());

/**
 * Lỗi từng ô trước khi gửi (AC3 — báo ngay tại ô thiếu). `hasSpace` = Không gian đã chọn có nơi lưu. Khách hàng: bắt Client + Brand,
 * Project / Dịch vụ tuỳ chọn. Riêng tư: chỉ người tạo.
 */
export function studioErrors(
  draft: TaskStudioDraft,
  opts: { viewerId: string; hasSpace: boolean; mode?: StudioFormMode },
): Partial<Record<StudioField, StudioErrorCode>> {
  const e: Partial<Record<StudioField, StudioErrorCode>> = {};
  if (!draft.title.trim()) e.title = "titleRequired";
  if (!draft.area) e.area = "areaRequired";
  else if (!opts.hasSpace || !draft.spaceId) e.area = "noSpace";
  if (draft.area === "CLIENTS") {
    if (!draft.customerId) e.customer = "customerRequired";
    else if (!draft.brandId) e.brand = "brandRequired";
  }
  const bulk = draft.assignMode === "bulk" && !draft.isPrivate;
  if (draft.recipientIds.length === 0) e.recipients = "recipientsRequired";
  // OGS-370: Giao đồng loạt — mỗi người nhận là PIC việc của mình (không có ô PIC), tối đa 50 người.
  else if (bulk && draft.recipientIds.length > BULK_ASSIGN_MAX) e.recipients = "bulkTooMany";
  if (!bulk) {
    if (!draft.picId || !draft.recipientIds.includes(draft.picId)) e.pic = "picRequired";
    else if (draft.isPrivate && (draft.picId !== opts.viewerId || draft.recipientIds.some((id) => id !== opts.viewerId))) e.pic = "privateOnlyMe";
  }
  if (draft.deadlineTime && !draft.deadline) e.deadlineTime = "deadlineTimeNeedsDate";
  if (linkBad(draft.inputLink)) e.inputLink = "linkInvalid";
  // Tạo nhanh: 3 khối thu gọn không gửi (studioPayload) → không bắt lỗi ở đó.
  if (opts.mode === "quick") return e;
  if (draft.approvalFlow === "managerCeo") {
    if (draft.isPrivate) e.reviewer = "privateNoReviewer";
    else if (!draft.reviewerId) e.reviewer = "reviewerRequired";
    else if (bulk && draft.recipientIds.includes(draft.reviewerId)) e.reviewer = "reviewerIsRecipient";
    else if (!bulk && draft.reviewerId === draft.picId) e.reviewer = "reviewerIsPic";
  }
  if (linkBad(draft.resultLink)) e.resultLink = "linkInvalid";
  if (draft.remindAt && !fromVnLocalInput(draft.remindAt)) e.remindAt = "remindAtInvalid";
  if (draft.waiting.name.trim().length > WAITING_NAME_MAX || draft.waiting.what.trim().length > WAITING_WHAT_MAX) e.waiting = "waitingTooLong";
  return e;
}

export function firstStudioError(errors: Partial<Record<StudioField, StudioErrorCode>>): StudioField | null {
  return STUDIO_FIELD_ORDER.find((f) => errors[f]) ?? null;
}

/** Còn dữ liệu chưa lưu so với lúc mở (đóng thì hỏi xác nhận). */
export function isStudioDirty(draft: TaskStudioDraft, initial: TaskStudioDraft): boolean {
  return JSON.stringify(draft) !== JSON.stringify(initial);
}

// ---------- Lỗi máy chủ → ô ----------

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const TASK_STUDIO_MSG = {
  privateOnlyMe: "Việc Riêng tư chỉ giao cho chính người tạo, không có người phối hợp",
  privateNoReviewer: "Việc Riêng tư không có người duyệt và chỉ nhắc chính người tạo",
} as const;

/** Câu lỗi máy chủ (nguyên văn) thuộc ô nào → hiện ngay dưới ô đó; không thuộc ô nào → vùng lỗi chung (null). */
export function studioServerErrorField(source: string): StudioField | null {
  switch (source) {
    case TASK_AREA_MSG.customerRequired:
    case TASK_AREA_MSG.customerNotFound:
      return "customer";
    case TASK_AREA_MSG.brandRequired:
    case TASK_AREA_MSG.brandNotOfCustomer:
    case TASK_AREA_MSG.brandArchived:
      return "brand";
    case TASK_AREA_MSG.areaDenied:
    case TASK_AREA_MSG.spaceNotInArea:
    case TASK_AREA_MSG.noClientsSpace:
    case TASK_AREA_MSG.noHrFinSpace:
    case TASK_AREA_MSG.noInternalSpace:
      return "area";
    case PRIVATE_ASSIGNEE_MSG:
    case TASK_STUDIO_MSG.privateOnlyMe:
      return "pic";
    case TASK_BATCH_MSG.tooMany:
    case TASK_BATCH_MSG.noAssignee:
      return "recipients";
    case TASK_APPROVAL_MSG.selfReviewer:
    case TASK_STUDIO_MSG.privateNoReviewer:
      return "reviewer";
    default:
      return null;
  }
}

// ---------- Dữ liệu gửi máy chủ ----------

/** Thứ trong tuần 1 = T2 … 7 = CN của 1 ngày. */
const isoWeekday = (ymd: Ymd) => {
  const d = dayOfWeek(ymd);
  return d === 0 ? 7 : d;
};

export interface TaskStudioPayload {
  area: StudioArea;
  spaceId?: string;
  title: string;
  description?: string;
  customerId?: string;
  brandId?: string;
  projectId?: string;
  serviceId?: string;
  assigneeId?: string;
  collaboratorIds?: string[];
  reviewerId?: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  status: StudioStatus;
  startDate?: string;
  deadline?: string;
  deadlineAt?: string;
  inputLinks?: string[];
  resultLinks?: string[];
  isPrivate?: boolean;
  recurrence?: { kind: "daily" } | { kind: "weekly"; weekdays: number[] } | { kind: "monthly" };
  remindBefore?: "30m" | "1d";
  remindUserIds?: string[];
  remindAt?: string;
  waiting?: WaitingInput;
  sourceOfGrowth?: string;
  sprintId?: string;
  parentId?: string;
  epicId?: string;
  idempotencyKey: string;
}

/** Giá trị trống của 3 khối thu gọn — Tạo nhanh gửi như chưa nhập. */
const QUICK_HIDDEN_RESET: Pick<
  TaskStudioDraft,
  "collaboratorIds" | "approvalFlow" | "reviewerId" | "resultLink" | "repeat" | "remindBefore" | "remindUserId" | "remindAt" | "waiting"
> = {
  collaboratorIds: [],
  approvalFlow: "os",
  reviewerId: "",
  resultLink: "",
  repeat: "none",
  remindBefore: "none",
  remindUserId: "",
  remindAt: "",
  waiting: EMPTY_STUDIO_WAITING,
};

/** Đã nhập gì ở 3 khối thu gọn chưa (đang Tạo nhanh mà có → báo "phần này không được lưu"). */
export function hasStudioAdvanced(draft: TaskStudioDraft): boolean {
  const w = draft.waiting;
  return (
    draft.collaboratorIds.length > 0 ||
    draft.approvalFlow !== "os" ||
    !!draft.reviewerId ||
    !!draft.resultLink.trim() ||
    draft.repeat !== "none" ||
    draft.remindBefore !== "none" ||
    !!draft.remindUserId ||
    !!draft.remindAt ||
    !!w.userId ||
    !!w.name.trim() ||
    !!w.what.trim() ||
    !!w.followUpDate
  );
}

/**
 * Bản nháp → dữ liệu gửi `createTaskFromStudio`. Việc chung = 1 việc: assigneeId = PIC chính, người nhận còn lại + Người phối hợp →
 * collaboratorIds. Không gian khác Khách hàng → không gửi Dự án của khách / Dịch vụ; Khách + Nhãn gửi khi còn trên form (v3 — ngữ cảnh khách).
 * Riêng tư → không gửi người phối hợp.
 * Nhắc ai mặc định PIC. Lặp hằng tuần lấy thứ của Ngày làm (không có → Deadline gốc → hôm nay).
 */
export function studioPayload(
  input: TaskStudioDraft,
  opts: {
    idempotencyKey: string;
    sourceOfGrowth?: string | null;
    now?: Date;
    /** Tạo nhanh → KHÔNG gửi 3 khối thu gọn (người phối hợp chọn thêm, duyệt, link kết quả, lặp, nhắc, đang chờ) dù đã nhập rồi chuyển chế độ. */
    mode?: StudioFormMode;
    /** Nơi mở (sprint / Epic cha / nhóm dự án) — chỉ gửi khi việc vẫn lưu đúng chỗ đó. */
    context?: Pick<TaskStudioContext, "spaceId" | "projectId" | "sprintId" | "parentId" | "epicId"> | null;
  },
): TaskStudioPayload {
  const draft = opts.mode === "quick" ? { ...input, ...QUICK_HIDDEN_RESET } : input;
  const clients = draft.area === "CLIENTS";
  const ctx = opts.context ?? null;
  const samePlace = !!ctx?.spaceId && ctx.spaceId === draft.spaceId;
  const placement = {
    ...(samePlace && ctx?.sprintId ? { sprintId: ctx.sprintId } : {}),
    ...(samePlace && ctx?.parentId && !draft.projectId ? { parentId: ctx.parentId } : {}),
    ...(ctx?.epicId && ctx.projectId && ctx.projectId === draft.projectId ? { epicId: ctx.epicId } : {}),
  };
  const others = draft.isPrivate ? [] : [...draft.recipientIds, ...draft.collaboratorIds].filter((id) => id && id !== draft.picId);
  const collaboratorIds = [...new Set(others)];
  const remindAt = draft.remindAt ? fromVnLocalInput(draft.remindAt) : null;
  const reminding = draft.remindBefore !== "none" || !!remindAt;
  const anchor = draft.startDate || draft.deadline || vnToday(opts.now);
  const description = quickCreateDescription(draft.description);
  const recurrence: TaskStudioPayload["recurrence"] =
    draft.repeat === "daily"
      ? { kind: "daily" }
      : draft.repeat === "weekly"
        ? { kind: "weekly", weekdays: [isoWeekday(anchor)] }
        : draft.repeat === "monthly"
          ? { kind: "monthly" }
          : undefined;
  return {
    area: draft.area as StudioArea,
    ...(draft.spaceId ? { spaceId: draft.spaceId } : {}),
    title: draft.title.trim(),
    ...(description ? { description } : {}),
    ...(draft.customerId ? { customerId: draft.customerId } : {}),
    ...(draft.customerId && draft.brandId ? { brandId: draft.brandId } : {}),
    ...(clients && draft.serviceId ? { serviceId: draft.serviceId } : {}),
    ...((clients && draft.customerId) || draft.area === "INTERNAL" ? (draft.projectId ? { projectId: draft.projectId } : {}) : {}),
    ...(draft.picId ? { assigneeId: draft.picId } : {}),
    ...(collaboratorIds.length ? { collaboratorIds } : {}),
    ...placement,
    ...(draft.approvalFlow === "managerCeo" && draft.reviewerId && !draft.isPrivate ? { reviewerId: draft.reviewerId } : {}),
    priority: PRIORITY_OF[draft.priority],
    status: draft.status,
    ...(draft.startDate ? { startDate: draft.startDate } : {}),
    ...quickCreateDeadlineInput(draft.deadline, draft.deadlineTime),
    ...(draft.inputLink.trim() ? { inputLinks: [draft.inputLink.trim()] } : {}),
    ...(draft.resultLink.trim() ? { resultLinks: [draft.resultLink.trim()] } : {}),
    ...(draft.isPrivate ? { isPrivate: true } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(draft.remindBefore !== "none" ? { remindBefore: draft.remindBefore } : {}),
    ...(reminding ? { remindUserIds: [(!draft.isPrivate && draft.remindUserId) || draft.picId].filter(Boolean) } : {}),
    ...(remindAt ? { remindAt } : {}),
    ...(draft.waiting.userId || draft.waiting.name.trim() || draft.waiting.what.trim() || draft.waiting.followUpDate
      ? { waiting: waitingInputOf(draft.waiting) }
      : {}),
    ...(clients && opts.sourceOfGrowth ? { sourceOfGrowth: opts.sourceOfGrowth } : {}),
    idempotencyKey: opts.idempotencyKey,
  };
}

// ---------- Giao đồng loạt (OGS-370) ----------

/** Dữ liệu gửi `createTaskBatchFromStudio`: như 1 việc nhưng không có PIC / Người phối hợp / Nhắc ai — mỗi người nhận là PIC + người được nhắc. */
export type TaskStudioBulkPayload = Omit<TaskStudioPayload, "assigneeId" | "collaboratorIds" | "remindUserIds"> & { assigneeIds: string[] };

export type TaskStudioSubmission = { kind: "single"; payload: TaskStudioPayload } | { kind: "bulk"; payload: TaskStudioBulkPayload };

/** Số task sẽ tạo khi bấm Lưu: Giao đồng loạt = số người nhận, Việc chung / Riêng tư = 1. */
export function studioTaskCount(draft: Pick<TaskStudioDraft, "assignMode" | "isPrivate" | "recipientIds">): number {
  return draft.assignMode === "bulk" && !draft.isPrivate ? draft.recipientIds.length : 1;
}

/**
 * Bản nháp → lần gửi. Việc chung / Riêng tư → 1 việc (studioPayload). Giao đồng loạt: chép mọi ô (tiêu đề, mô tả, Không gian / khách, ngày
 * làm, deadline, người duyệt, nhắc, To-do, Others, nguồn tạo, lặp lại, đang chờ) sang từng task; KHÔNG có Người phối hợp chung; nhắc PIC của
 * từng task (không lặp nhắc 1 người N lần). Chọn đúng 1 người → tạo 1 task như thường (spec mục 9).
 */
export function studioSubmission(draft: TaskStudioDraft, opts: Parameters<typeof studioPayload>[1]): TaskStudioSubmission {
  if (draft.assignMode !== "bulk" || draft.isPrivate) return { kind: "single", payload: studioPayload(draft, opts) };
  const ids = [...new Set(draft.recipientIds)];
  const first = ids[0] ?? "";
  const asOne = studioPayload({ ...draft, recipientIds: first ? [first] : [], picId: first, collaboratorIds: [], remindUserId: "" }, opts);
  if (ids.length <= 1) return { kind: "single", payload: asOne };
  const rest: Partial<TaskStudioPayload> = { ...asOne };
  delete rest.assigneeId;
  delete rest.collaboratorIds;
  delete rest.remindUserIds;
  return { kind: "bulk", payload: { ...(rest as Omit<TaskStudioPayload, "assigneeId" | "collaboratorIds" | "remindUserIds">), assigneeIds: ids } };
}

/** Khoá chống trùng của 1 lần mở form (bấm Lưu 2 lần / mạng chập chờn → 1 việc). Tiền tố "task:" để không đụng khoá của form Client. */
export function newTaskStudioKey(random: () => string = defaultRandom): string {
  return `task:${random()}`;
}

function defaultRandom(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
