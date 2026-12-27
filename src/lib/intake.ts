// Discovery (UI) = intake (code): bước QUYẾT ĐỊNH CÓ LÀM / KHI NÀO LÀM một User Story, tách khỏi status (tiến độ).
// Module THUẦN, dùng được cả client lẫn server: chỉ import KIỂU từ @prisma/client + hàm thuần của bug-rules.
// Không import @/lib/epic-type (module đó import db) → dùng chuỗi "Epic".
// Luật (owner chốt 2026-10-21, docs/_handoff-2026-10-21/feature-decisions-2026-10-21.md):
//  - 5 trạng thái: PROPOSED "Cần quyết định" · NEXT "Tiếp theo" · LATER "Để sau" (3 trạng thái này còn ở Discovery,
//    chưa vào Backlog) · ACCEPTED "Làm ngay" (đã vào Backlog) · DECLINED "Không làm" (lý do bắt buộc).
//  - Ai quyết định: MỌI thành viên space có quyền SỬA item (mức "edit" của docs/AUTHZ.md). Không có key decide_issue.
//  - Chỉ space SCRUM; chỉ loại không phải Epic / Subtask / Deal / Bug.
// Thiết kế + SQL: docs/discovery-intake.md.

import type { Prisma, WorkItemIntake, WorkItemStatus } from "@prisma/client";
import { isBugWorkItemTypeName } from "@/lib/bug-rules";
import type { DiscoveryWaitReason } from "@/lib/discovery-queue";
import type { DiscoveryScore } from "@/lib/discovery-score";

export type { WorkItemIntake };

// ---------- Nhãn ----------

/** Tên trạng thái (câu chữ đầy đủ). Record đủ mọi giá trị enum → thêm giá trị mới mà quên ở đây sẽ lỗi tsc. */
export const INTAKE_LABEL: Record<WorkItemIntake, string> = {
  PROPOSED: "Cần quyết định",
  NEXT: "Tiếp theo",
  LATER: "Để sau",
  ACCEPTED: "Làm ngay",
  DECLINED: "Không làm",
};

/** Chữ trong lozenge (ô trạng thái của dòng / panel), cùng kiểu chữ hoa với "TO DO" / "DONE". */
export const INTAKE_LOZENGE: Record<WorkItemIntake, string> = {
  PROPOSED: "CẦN QUYẾT ĐỊNH",
  NEXT: "TIẾP THEO",
  LATER: "ĐỂ SAU",
  ACCEPTED: "LÀM NGAY",
  DECLINED: "KHÔNG LÀM",
};

/** Câu giải thích ngắn (tooltip / dòng phụ). */
export const INTAKE_HINT: Record<WorkItemIntake, string> = {
  PROPOSED: "Cần quyết định — chưa vào Backlog/Sprint",
  NEXT: "Tiếp theo — làm sau các việc đang chạy, chưa vào Backlog",
  LATER: "Để sau — chưa làm trong thời gian tới, chưa vào Backlog",
  ACCEPTED: "Làm ngay — đã vào Backlog",
  DECLINED: "Không làm — giữ lại kèm lý do, mở lại được",
};

/** Class Tailwind của lozenge (cùng dạng WORK_ITEM_STATUS_BADGE: nền + chữ + viền). */
export const INTAKE_BADGE: Record<WorkItemIntake, string> = {
  PROPOSED: "bg-violet-50 text-violet-700 border-violet-200",
  NEXT: "bg-teal-50 text-teal-700 border-teal-200",
  LATER: "bg-amber-50 text-amber-800 border-amber-200",
  ACCEPTED: "bg-blue-50 text-blue-700 border-blue-200",
  DECLINED: "bg-slate-100 text-slate-600 border-slate-200",
};

/** Chấm màu của trạng thái (mục menu "chuyển sang …", số đếm trên mục). */
export const INTAKE_DOT: Record<WorkItemIntake, string> = {
  PROPOSED: "bg-violet-500",
  NEXT: "bg-teal-500",
  LATER: "bg-amber-500",
  ACCEPTED: "bg-blue-500",
  DECLINED: "bg-slate-400",
};

/** Mọi giá trị enum, theo thứ tự hiển thị. */
export const WORK_ITEM_INTAKES = Object.keys(INTAKE_LABEL) as WorkItemIntake[];

export function isWorkItemIntake(value: unknown): value is WorkItemIntake {
  return typeof value === "string" && Object.hasOwn(INTAKE_LABEL, value);
}

// ---------- Fragment truy vấn ----------

/** Fragment DUY NHẤT cho mọi truy vấn "việc đang làm" (Backlog, Sprint, Timeline, My Tasks, Calendar, JQL…). */
export const IN_DELIVERY = { intake: "ACCEPTED" } as const satisfies Prisma.WorkItemWhereInput;

/** Trạng thái còn ở Discovery chờ đưa vào làm (chưa vào Backlog, chưa bị Không làm). */
export const PENDING_INTAKES = ["PROPOSED", "NEXT", "LATER"] as const satisfies readonly WorkItemIntake[];

/** Fragment "đang ở Discovery" (Cần quyết định / Tiếp theo / Để sau) — chip "+N trong Discovery" của epic. */
export const IN_DISCOVERY = { intake: { in: [...PENDING_INTAKES] } } satisfies Prisma.WorkItemWhereInput;

export function isPendingIntake(intake: WorkItemIntake): boolean {
  return (PENDING_INTAKES as readonly WorkItemIntake[]).includes(intake);
}

/** 4 cột intake. createWorkItem / updateWorkItem chung KHÔNG được nhận các cột này từ client. */
export const INTAKE_FIELDS = ["intake", "intakeNote", "intakeDecidedAt", "intakeDecidedById"] as const;
export type IntakeField = (typeof INTAKE_FIELDS)[number];

// ---------- Giới hạn ----------

/** Cột intakeNote VarChar(500). */
export const INTAKE_NOTE_MAX = 500;
/** Lý do "Không làm": tối thiểu N ký tự (sau trim). */
export const DECLINE_NOTE_MIN = 3;
/** Số item tối đa của 1 lần quyết định hàng loạt. */
export const INTAKE_BULK_MAX = 100;

/** Gợi ý lý do "Không làm" (chip bấm để điền vào ô lý do). */
export const DECLINE_REASON_CHIPS = [
  "Trùng với việc khác",
  "Không phù hợp mục tiêu hiện tại",
  "Giá trị thấp so với công sức",
  "Chưa đủ thông tin",
  "Khách hàng không cần",
] as const;

// ---------- Quyết định & chuyển trạng thái ----------

/** Thứ tự = thứ tự nút / mục menu. */
export const INTAKE_DECISIONS = ["ACCEPT", "PLAN_NEXT", "PLAN_LATER", "UNPLAN", "DECLINE", "REOPEN", "SEND_BACK"] as const;
export type IntakeDecision = (typeof INTAKE_DECISIONS)[number];

export function isIntakeDecision(value: unknown): value is IntakeDecision {
  return typeof value === "string" && (INTAKE_DECISIONS as readonly string[]).includes(value);
}

/**
 * Bảng chuyển trạng thái: decision chỉ áp được cho item đang ở 1 trong `from`, xong thành `to`.
 * Cần quyết định ↔ Tiếp theo ↔ Để sau (thứ tự nào cũng được); 3 trạng thái đó → Làm ngay / Không làm;
 * Không làm → Cần quyết định (Mở lại); Làm ngay → Cần quyết định (Đưa về Discovery, xem sendBackBlocker).
 */
export const INTAKE_TRANSITIONS: Record<IntakeDecision, { from: readonly WorkItemIntake[]; to: WorkItemIntake }> = {
  ACCEPT: { from: PENDING_INTAKES, to: "ACCEPTED" },
  PLAN_NEXT: { from: ["PROPOSED", "LATER"], to: "NEXT" },
  PLAN_LATER: { from: ["PROPOSED", "NEXT"], to: "LATER" },
  UNPLAN: { from: ["NEXT", "LATER"], to: "PROPOSED" },
  DECLINE: { from: PENDING_INTAKES, to: "DECLINED" },
  REOPEN: { from: ["DECLINED"], to: "PROPOSED" },
  SEND_BACK: { from: ["ACCEPTED"], to: "PROPOSED" },
};

/** Chữ trên nút / mục menu. */
export const INTAKE_DECISION_LABEL: Record<IntakeDecision, string> = {
  ACCEPT: "Làm ngay → Backlog",
  PLAN_NEXT: "Tiếp theo",
  PLAN_LATER: "Để sau",
  UNPLAN: "Về Cần quyết định",
  DECLINE: "Không làm",
  REOPEN: "Mở lại",
  SEND_BACK: "Đưa về Discovery",
};

/** Quyết định ghi dấu "ai / lúc nào" (intakeDecidedAt / By + ghi chú). Các quyết định khác xoá dấu (History còn giữ). */
export function isStampedDecision(decision: IntakeDecision): boolean {
  return decision === "ACCEPT" || decision === "DECLINE" || decision === "PLAN_NEXT" || decision === "PLAN_LATER";
}

/**
 * Chỗ đặt item sau quyết định (backlogOrder): Làm ngay → cuối Backlog; Tiếp theo / Để sau → cuối mục đích (xếp hàng sau
 * các mục đã chọn trước); Về Cần quyết định / Đưa về Discovery → đầu "Cần quyết định"; còn lại giữ nguyên.
 */
export type IntakePlacement = "backlogEnd" | "sectionEnd" | "sectionTop" | null;
export const INTAKE_PLACEMENT: Record<IntakeDecision, IntakePlacement> = {
  ACCEPT: "backlogEnd",
  PLAN_NEXT: "sectionEnd",
  PLAN_LATER: "sectionEnd",
  UNPLAN: "sectionTop",
  DECLINE: null,
  REOPEN: null,
  SEND_BACK: "sectionTop",
};

/** Câu toast sau khi quyết định thành công (`key` = "APP-12", hoặc "3 mục" khi làm hàng loạt). */
export function intakeDecisionToast(decision: IntakeDecision, key: string): string {
  switch (decision) {
    case "ACCEPT":
      return `Đã đưa ${key} vào Backlog`;
    case "PLAN_NEXT":
      return `Đã chuyển ${key} sang Tiếp theo`;
    case "PLAN_LATER":
      return `Đã chuyển ${key} sang Để sau`;
    case "UNPLAN":
      return `Đã chuyển ${key} về Cần quyết định`;
    case "DECLINE":
      return `Đã chuyển ${key} sang Không làm`;
    case "REOPEN":
      return `Đã mở lại ${key} — về Cần quyết định`;
    case "SEND_BACK":
      return `Đã đưa ${key} về Discovery`;
  }
}

/**
 * Quyết định đảo ngược cho nút "Hoàn tác" (null = không có). `from` = trạng thái TRƯỚC của các item.
 * Làm ngay → Đưa về Discovery; Không làm → Mở lại (cả hai về Cần quyết định). Đổi giữa Cần quyết định / Tiếp theo /
 * Để sau → đổi lại đúng chỗ cũ khi mọi item cùng 1 trạng thái trước.
 */
export function undoIntakeDecision(decision: IntakeDecision, from: readonly WorkItemIntake[]): IntakeDecision | null {
  if (decision === "ACCEPT") return "SEND_BACK";
  if (decision === "DECLINE") return "REOPEN";
  if (decision !== "PLAN_NEXT" && decision !== "PLAN_LATER" && decision !== "UNPLAN") return null;
  const previous = new Set(from);
  if (previous.size !== 1) return null;
  const [back] = previous;
  const now = INTAKE_TRANSITIONS[decision].to;
  return INTAKE_DECISIONS.find((d) => INTAKE_TRANSITIONS[d].to === back && INTAKE_TRANSITIONS[d].from.includes(now)) ?? null;
}

/** Tooltip khi người xem không có quyền quyết định (= không có quyền sửa item). */
export const INTAKE_NO_PERMISSION_HINT = "Chỉ thành viên có quyền sửa mục này mới quyết định được";

/** Câu báo khi item không còn ở trạng thái `from` của decision (người khác vừa đổi) — tải lại trang. */
export const INTAKE_CONFLICT = "Đề xuất vừa được người khác cập nhật — tải lại trang";

/** Mã người dùng thấy: "TASK-0012" (null khi chưa có — OGS-331: không hiện khoá KEY-n, giao diện hiện tên). */
export function intakeItemKey(item: { taskCode?: string | null } | null | undefined): string | null {
  return item?.taskCode || null;
}

// ---------- Luật ----------

/** Space duy nhất có Discovery. Nhận `string` (không phải enum) để vẫn biên dịch khi enum SpaceType đổi. */
export const DISCOVERY_SPACE_TYPE = "SCRUM";

/** Loại không bao giờ vào Discovery (so sánh không phân biệt hoa thường). Bug-like xét riêng bằng isBugWorkItemTypeName. */
const NON_PROPOSABLE_TYPE_NAMES = new Set(["epic", "subtask", "deal"]);

/**
 * Loại work item đưa vào Discovery được (danh sách CHẶN, không phải danh sách cho phép: đổi tên "Story" không làm hỏng).
 * Chặn: không có loại, Epic, Subtask, Deal, mọi loại có chữ "bug". Dùng cho bộ lọc picker loại ở ô tạo nhanh.
 */
export function isProposableTypeName(typeName: string | null | undefined): boolean {
  const name = (typeName ?? "").trim().toLowerCase();
  if (!name || NON_PROPOSABLE_TYPE_NAMES.has(name)) return false;
  return !isBugWorkItemTypeName(name);
}

/** Item loại `typeName` trong space loại `spaceType` có thể ở Discovery (đề xuất / mở lại / đưa về). */
export function canBeProposed(typeName: string | null | undefined, spaceType: string | null | undefined): boolean {
  return spaceType === DISCOVERY_SPACE_TYPE && isProposableTypeName(typeName);
}

/** Câu báo khi loại / space không hợp lệ cho Discovery. */
export const PROPOSE_TYPE_DENIED = "Chỉ Story/Task của space Scrum mới đưa vào Discovery được";

/** Câu báo khi ghi trường "giao hàng" (sprint / version / trạng thái) lên item chưa vào Backlog (khác Làm ngay). */
export function notInDeliveryMessage(intake: WorkItemIntake): string {
  return intake === "DECLINED"
    ? "US đã bị Không làm — bấm Mở lại rồi Làm ngay trước khi xếp sprint / đổi trạng thái / gắn version"
    : "US đang ở Discovery — bấm Làm ngay trước khi xếp sprint / đổi trạng thái / gắn version";
}

/** Patch của updateWorkItem (hoặc các action ghi sprint / release / status) mà luật Discovery quan tâm. */
export interface DeliveryPatch {
  sprintId?: string | null;
  releaseId?: string | null;
  status?: WorkItemStatus | string;
  /** undefined = không đổi loại; null = gỡ loại. */
  typeId?: string | null;
}

/**
 * Lý do chặn (null = cho phép) khi ghi `patch` lên item chưa ACCEPTED (Cần quyết định / Tiếp theo / Để sau / Không làm):
 * gán sprint / version khác null, đổi status khác TODO, đổi sang loại không ở Discovery được (`nextTypeName` = tên loại
 * mới; truyền khi patch.typeId là chuỗi). Item ACCEPTED → luôn null.
 */
export function deliveryWriteBlocker(
  current: { intake: WorkItemIntake },
  patch: DeliveryPatch,
  nextTypeName?: string | null,
): string | null {
  if (current.intake === "ACCEPTED") return null;
  if (patch.sprintId || patch.releaseId) return notInDeliveryMessage(current.intake);
  if (patch.status !== undefined && patch.status !== "TODO") return notInDeliveryMessage(current.intake);
  if (patch.typeId === null) return PROPOSE_TYPE_DENIED;
  if (patch.typeId !== undefined && !isProposableTypeName(nextTypeName)) return PROPOSE_TYPE_DENIED;
  return null;
}

/** Dữ liệu để xét "Đưa về Discovery" (SEND_BACK). Trường đếm không biết (phía client) → bỏ qua, server kiểm lại. */
export interface SendBackCheck {
  intake: WorkItemIntake;
  status: WorkItemStatus | string;
  sprintId: string | null;
  releaseId: string | null;
  typeName: string | null | undefined;
  spaceType: string | null | undefined;
  /** Số khối lịch Calendar gắn với item hoặc subtask của nó. undefined = chưa biết. */
  timeBlockCount?: number;
  /** Item có Bug liên kết (bản ghi Bug của QA). undefined = chưa biết. */
  hasLinkedBug?: boolean;
  /** Số subtask đã bắt đầu (khác TO DO). undefined = chưa biết. */
  startedSubtaskCount?: number;
}

/**
 * Lý do KHÔNG đưa về Discovery được (null = được): phải đang ACCEPTED, loại / space hợp lệ, TO DO (cả việc lẫn mọi
 * subtask), chưa vào sprint, chưa gắn version, chưa có lịch trên Calendar (kể cả của subtask), không có Bug liên kết.
 */
export function sendBackBlocker(row: SendBackCheck): string | null {
  if (row.intake !== "ACCEPTED") return "Chỉ việc đã vào Backlog mới đưa về Discovery được";
  if (!canBeProposed(row.typeName, row.spaceType)) return PROPOSE_TYPE_DENIED;
  if (row.status !== "TODO") return "Việc đã bắt đầu (khác To do) — không đưa về Discovery được";
  if ((row.startedSubtaskCount ?? 0) > 0) return "Việc có subtask đã bắt đầu — không đưa về Discovery được";
  if (row.sprintId) return "Việc đang nằm trong sprint — gỡ khỏi sprint trước";
  if (row.releaseId) return "Việc đã gắn version — gỡ version trước";
  if ((row.timeBlockCount ?? 0) > 0) return "Việc đã được xếp lịch trên Calendar — xoá lịch trước";
  if (row.hasLinkedBug) return "Việc có Bug liên kết — không đưa về Discovery được";
  return null;
}

/** 1 mục menu / nút quyết định. `enabled` false → hiện mờ kèm `reason` (tooltip). */
export interface IntakeAction {
  decision: IntakeDecision;
  label: string;
  enabled: boolean;
  reason: string | null;
  /** primary = nút xanh "Làm ngay → Backlog"; danger = "Không làm" (đỏ); neutral = còn lại. */
  tone: "primary" | "danger" | "neutral";
}

function decisionTone(decision: IntakeDecision): IntakeAction["tone"] {
  if (decision === "ACCEPT") return "primary";
  return decision === "DECLINE" ? "danger" : "neutral";
}

function action(decision: IntakeDecision, reason: string | null = null): IntakeAction {
  return { decision, label: INTAKE_DECISION_LABEL[decision], enabled: reason === null, reason, tone: decisionTone(decision) };
}

/**
 * Các quyết định người xem làm được trên 1 item. Mọi menu / nút dựng từ đây; server kiểm lại bằng cùng luật.
 * `canEdit` = người xem có quyền quyết định ở Discovery ("issue.decide" của vai trò trong space; mặc định Owner / Quản lý /
 * Thành viên — như trước: ai sửa được thì quyết định được).
 *  - Không có quyền → [] (UI hiện lozenge chỉ-đọc + INTAKE_NO_PERMISSION_HINT).
 *  - Cần quyết định / Tiếp theo / Để sau → Làm ngay, 2 trạng thái còn lại, Không làm. Không làm → Mở lại.
 *  - ACCEPTED → "Đưa về Discovery" (mờ kèm lý do nếu bị chặn), chỉ với loại / space hợp lệ; loại khác → [].
 */
export function availableIntakeActions(row: SendBackCheck, canEdit: boolean): IntakeAction[] {
  if (!canEdit) return [];
  if (row.intake === "ACCEPTED") {
    return canBeProposed(row.typeName, row.spaceType) ? [action("SEND_BACK", sendBackBlocker(row))] : [];
  }
  return INTAKE_DECISIONS.filter((d) => d !== "SEND_BACK" && INTAKE_TRANSITIONS[d].from.includes(row.intake)).map((d) => action(d));
}

/** Lý do decision không áp được cho item đang ở `current` (null = áp được). Chỉ xét bảng chuyển trạng thái. */
export function intakeTransitionBlocker(decision: IntakeDecision, current: WorkItemIntake): string | null {
  return INTAKE_TRANSITIONS[decision].from.includes(current) ? null : INTAKE_CONFLICT;
}

// ---------- Tab Discovery ----------

// Mục / URL / cột dòng / kiểu dữ liệu của tab: src/lib/intake-sections.ts (re-export ở đây — nơi dùng import @/lib/intake).
export * from "./intake-sections";

/** Dự án + điểm PO của 1 mục Discovery (panel) — spec 2026-11-10 mục 4.4. */
export interface DiscoveryProjectInfo {
  /** Dự án mục chấm điểm cho (null = chưa rõ). */
  project: { id: string; name: string } | null;
  /** Dự án của space (ô chọn Dự án / hộp "Làm ngay"). */
  projects: { id: string; name: string }[];
  score: DiscoveryScore | null;
  /** Impact × Reach ÷ Effort (1 số lẻ); null = PO chưa chấm. */
  priority: number | null;
  scoredAt: Date | null;
  /** Tên bot / người chấm. */
  scoredBy: string | null;
  /** Mục "Làm ngay" chưa được PO nhận: đang chờ gì (null = không chờ / đã nhận). */
  waitReason: DiscoveryWaitReason | null;
  /** Người xem đổi được ô Dự án (quyền sửa mục). */
  canSetProject: boolean;
}

/** Kết quả getIntakeDecisionInfo (thanh intake trên panel item, menu "Đưa về Discovery"). Server quyết định nút nào bật. */
export interface IntakeDecisionInfo {
  id: string;
  key: string | null;
  intake: WorkItemIntake;
  note: string | null;
  decidedAt: Date | null;
  decidedBy: { id: string; name: string } | null;
  /** Người đề xuất = reporter; lúc đề xuất = createdAt. */
  proposedBy: { id: string; name: string } | null;
  proposedAt: Date;
  /** Loại / space hợp lệ cho Discovery (false → không hiện gì liên quan Discovery cho item này). */
  eligible: boolean;
  canEdit: boolean;
  actions: IntakeAction[];
  /** Lý do chặn "Đưa về Discovery" (null = được, hoặc không áp dụng). */
  sendBackReason: string | null;
  /** Dự án + điểm PO (null = mục không dùng Discovery). */
  discovery: DiscoveryProjectInfo | null;
}

/** Kết quả decideIntake. `from` = trạng thái trước của từng item (nút Hoàn tác — undoIntakeDecision). */
export interface IntakeDecisionResult {
  decision: IntakeDecision;
  spaceId: string;
  updated: { id: string; key: string | null; intake: WorkItemIntake; from: WorkItemIntake }[];
}

/** Kết quả proposeWorkItem. */
export interface ProposeWorkItemResult {
  id: string;
  key: string | null;
  spaceId: string;
}
