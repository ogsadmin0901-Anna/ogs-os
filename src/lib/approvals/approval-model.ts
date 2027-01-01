import { ActionError } from "@/lib/action-error";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { annexStatusOf } from "@/lib/annexes/annex-model";
import { quoteActorOf, quoteCan, type QuoteActor, type QuoteCustomerFacts } from "@/lib/quotes/quote-model";
import { budgetActorOf, budgetCan, type BudgetActor, type BudgetCustomerFacts } from "@/lib/budgets/budget-model";
import { APPROVAL_LEVEL_CEO, APPROVAL_LEVEL_MANAGER, type ApprovalLevel } from "@/lib/task-approval-model";
import { changeRequestReasonError } from "@/lib/task-review-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

// OGS-179 — nút "Chờ tôi duyệt" trên màn Công việc: gộp mọi mục đang chờ NGƯỜI XEM duyệt từ 5 nguồn (báo giá OGS-176, phụ lục OGS-177,
// kế hoạch + ngân sách OGS-178, việc 2 cấp OGS-172). Luật THUẦN (không import db) — test: approval-model.test.ts. Phần đọc / ghi DB:
// approval-server.ts. KHÔNG viết luật duyệt mới: ai được duyệt gì lấy từ hàm quyền của từng nguồn (quoteCan, budgetCan, cấp đang chờ
// của việc); Duyệt / Trả sửa gọi hàm sẵn có của nguồn. Yêu cầu chi không vào hàng chờ (hệ thống tự ra kết quả).
//
// Ai thấy (spec mục 8): CEO / Quản trị (phạm vi xem "all", không phải bot) — báo giá Chờ CEO duyệt, phụ lục Chờ CEO duyệt, kế hoạch /
// ngân sách Đã trình, việc FIN / People chờ cấp CEO (+ việc chờ cấp CEO mà mình là Người duyệt đã chọn). Manager (nhóm vai trò manager
// của OGS-174) — trong team mình: báo giá Chờ quản lý rà, kế hoạch / ngân sách Nháp (chờ Duyệt để trình), việc chờ cấp 1 mà mình là
// Người duyệt. Vai khác → 403.
//
// OGS-323 — thêm loại dòng "Duyệt code" (kind "code"): việc đang chờ duyệt code (nhãn ai:cho-duyet-code) mà người xem là NGƯỜI CHỊU
// TRÁCH NHIỆM duyệt (codeReviewResponsible — đúng 1 người / việc, người đang nhận chuông "Chờ bạn duyệt code"; KHÔNG luật mới, admin không
// tự thấy mọi PR). Nguồn chung: listMyPendingReviews(session, { includeCodeReview }) (approval-server.ts) — nút / chip "Chờ tôi duyệt" gọi
// có Duyệt code, khối "Chờ CEO duyệt" + cảnh báo CEO gọi như cũ (listMyApprovals — không có Duyệt code). Dòng Duyệt code không có Duyệt /
// Trả sửa trên danh sách (phải mở việc xem thay đổi): chỉ link PR + Mở việc. Ai có ít nhất 1 dòng thì thấy nút (approvalsEntryVisible).
// OGS-318 (Anna 28/12): thẻ Duyệt mã trong Hộp xử lý có nút Duyệt mã + Trả sửa ngay trên thẻ (cạnh Xem PR) — gọi ĐÚNG luồng duyệt code
// sẵn có (actions/code-review.ts approveCode / requestCodeChanges: ai bấm được, bước kế, gộp vào develop do đó quyết). Trả sửa = góp ý
// cho Agent Dev, lý do bắt buộc. Sau Duyệt mã, màn theo dõi kết quả gộp (codeMergeOutcome) để báo lỗi khi PR xung đột.

// ---------- Loại mục ----------

/**
 * Thứ tự nhóm trong danh sách: Báo giá · Phụ lục · Kế hoạch · Ngân sách · Việc · Phiếu OT · Chỉnh công (OGS-423) · Duyệt code (OGS-323).
 * OGS-423: phiếu OT / đề nghị chỉnh công hiện cho ĐÚNG người đến lượt duyệt (quản lý trực tiếp theo hồ sơ, Nhân sự, CEO) — kể cả người
 * không có hàng chờ Duyệt kết quả khác (ai có ít nhất 1 dòng thì thấy nút). Luật ai duyệt: ot-server / attendance-correction-server.
 */
export const APPROVAL_KINDS = ["quote", "annex", "plan", "budget", "task", "ot", "correction", "code"] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

/** Loại duyệt của 1 dòng (OGS-323 spec mục 6): Duyệt code (PR của Agent AI) / Duyệt kết quả (mọi nguồn còn lại). */
export type ReviewKind = "code_review" | "result_review";
export const reviewKindOf = (kind: ApprovalKind): ReviewKind => (kind === "code" ? "code_review" : "result_review");

export const isApprovalKind = (v: unknown): v is ApprovalKind => typeof v === "string" && (APPROVAL_KINDS as readonly string[]).includes(v);

const SOURCE_ID_MAX = 40;

/** id của 1 dòng = "<loại>:<id gốc>" (spec mục 6 — API chỉ có 1 tham số :id mà phải biết gọi nguồn nào). */
export const approvalItemId = (kind: ApprovalKind, sourceId: string): string => `${kind}:${sourceId}`;

/** Tách id dòng → loại + id gốc. Sai dạng → null. Chấp nhận cả dạng đã mã hoá URL ("quote%3Aabc"). */
export function parseApprovalItemId(raw: unknown): { kind: ApprovalKind; sourceId: string } | null {
  if (typeof raw !== "string") return null;
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const at = value.indexOf(":");
  if (at <= 0) return null;
  const kind = value.slice(0, at);
  const sourceId = value.slice(at + 1);
  if (!isApprovalKind(kind) || !sourceId || sourceId.length > SOURCE_ID_MAX || !/^[A-Za-z0-9_-]+$/.test(sourceId)) return null;
  return { kind, sourceId };
}

// ---------- Người xem ----------

export type ApprovalViewer =
  | { kind: "ceo"; userId: string; quote: QuoteActor; budget: BudgetActor }
  | { kind: "manager"; userId: string; quote: QuoteActor; budget: BudgetActor };

/**
 * Người xem có hàng chờ duyệt không: CEO / Quản trị (phạm vi "all", không phải bot) hoặc nhóm Manager (OGS-174). Staff / Finance / People /
 * bot → null (không thấy nút, API 403). Dùng chung tác nhân của từng nguồn (quoteActorOf, budgetActorOf) để luật quyền khớp nguồn.
 */
export function approvalViewerOf(userId: string, scope: WorkViewScope, isBot: boolean): ApprovalViewer | null {
  if (isBot) return null;
  const quote = quoteActorOf(userId, scope, false);
  const budget = budgetActorOf(userId, scope, false);
  if (scope.kind === "all") return { kind: "ceo", userId, quote, budget };
  if (scope.groups.includes("manager")) return { kind: "manager", userId, quote, budget };
  return null;
}

/** Cấp của bước đang chờ người xem: 1 = bước Manager (rà / duyệt để trình / cấp 1), 2 = bước CEO. */
export const viewerLevel = (viewer: Pick<ApprovalViewer, "kind">): ApprovalLevel => (viewer.kind === "ceo" ? APPROVAL_LEVEL_CEO : APPROVAL_LEVEL_MANAGER);

// ---------- Trạng thái "đang chờ người xem" của từng nguồn ----------

export type QuoteWaitStatus = "PENDING_MANAGER" | "PENDING_CEO";
export type BudgetWaitStatus = "DRAFT" | "SUBMITTED";

/** Báo giá chờ người xem: CEO → Chờ CEO duyệt; Manager → Chờ quản lý rà. */
export const quoteWaitStatus = (viewer: Pick<ApprovalViewer, "kind">): QuoteWaitStatus => (viewer.kind === "ceo" ? "PENDING_CEO" : "PENDING_MANAGER");
/** Bước duyệt báo giá tương ứng (gọi stepQuoteFor). */
export const quoteApproveAction = (viewer: Pick<ApprovalViewer, "kind">) => (viewer.kind === "ceo" ? ("ceo-approve" as const) : ("mgr-approve" as const));
/** Kế hoạch / ngân sách chờ người xem: CEO → Đã trình; Manager → Nháp (chờ Duyệt để trình). */
export const budgetWaitStatus = (viewer: Pick<ApprovalViewer, "kind">): BudgetWaitStatus => (viewer.kind === "ceo" ? "SUBMITTED" : "DRAFT");

export function quoteWaitsFor(viewer: ApprovalViewer, quote: { status: string; customer: QuoteCustomerFacts }): boolean {
  if (quote.status !== quoteWaitStatus(viewer)) return false;
  return quoteCan(viewer.quote, quote.customer, quoteApproveAction(viewer));
}

/** Phụ lục: chỉ CEO duyệt (annexCan "ceo-approve" = CEO / Quản trị) — Manager không thấy phụ lục. OGS-368: phụ lục chờ CEO = «Đang soạn»
 *  (kể cả trạng thái cũ chưa chuyển) + đã có link bản nháp + CEO chưa duyệt. */
export function annexWaitsFor(viewer: ApprovalViewer, annex: { status: string; finalFileUrl: string | null; ceoApprovedAt: Date | string | null }): boolean {
  return viewer.kind === "ceo" && annexStatusOf(annex.status) === "DRAFTING" && !!annex.finalFileUrl?.trim() && !annex.ceoApprovedAt;
}

/** Kế hoạch / ngân sách: CEO → Đã trình; Manager trong team khách của Nhãn → Nháp (budgetCan "submit"). */
export function budgetWaitsFor(viewer: ApprovalViewer, row: { status: string; customer: BudgetCustomerFacts }): boolean {
  if (row.status !== budgetWaitStatus(viewer)) return false;
  return budgetCan(viewer.budget, row.customer, viewer.kind === "ceo" ? "final-approve" : "submit");
}

/** Việc FIN / People (spec mục 8): space HR & FIN, Không gian Finance / People, hoặc workspace finance_legal / people. */
export function isFinOrPeopleTask(task: { spaceType: string | null | undefined; area: string | null | undefined; workspace: string | null | undefined }): boolean {
  if (isHrFinSpaceType(task.spaceType)) return true;
  if (task.area === "FINANCE" || task.area === "PEOPLE") return true;
  return task.workspace === "finance_legal" || task.workspace === "people";
}

export interface TaskWaitFacts {
  /** Cấp đang chờ (pendingApprovalLevel của OGS-172) — null = không chờ duyệt. */
  pending: ApprovalLevel | null;
  assigneeId: string | null;
  reviewerId: string | null;
  /** Người làm là Agent AI — việc của Agent không theo luồng duyệt 2 cấp. */
  assigneeIsAgent: boolean;
  spaceType: string | null | undefined;
  area: string | null | undefined;
  workspace: string | null | undefined;
}

/**
 * Việc chờ người xem — chỉ đúng cấp đang chờ (spec mục 9): Manager → cấp 1 và mình là Người duyệt đã chọn (luật cấp 1 của OGS-172);
 * CEO → cấp CEO và là việc FIN / People hoặc mình là Người duyệt đã chọn. Người làm không tự duyệt, việc của Agent không vào hàng chờ.
 */
export function taskWaitsFor(viewer: ApprovalViewer, task: TaskWaitFacts): boolean {
  if (task.pending === null || task.assigneeIsAgent) return false;
  if (task.assigneeId && task.assigneeId === viewer.userId) return false;
  if (task.pending !== viewerLevel(viewer)) return false;
  const isReviewer = !!task.reviewerId && task.reviewerId === viewer.userId;
  if (viewer.kind === "manager") return isReviewer;
  return isReviewer || isFinOrPeopleTask(task);
}

/**
 * Trả sửa có ở bước này không: kế hoạch / ngân sách ở Nháp (bước Duyệt để trình của Manager) chưa được trình nên không có chỗ để trả về —
 * Manager sửa thẳng ở Nháp. Các bước khác: có.
 */
export function canRequestChangesAt(viewer: Pick<ApprovalViewer, "kind">, kind: ApprovalKind): boolean {
  if (kind === "code") return true;
  // OGS-368: phụ lục không còn bước "trình / trả về Nháp" — PIC tự đổi trạng thái; CEO chỉ Duyệt (không Trả sửa).
  if (kind === "annex") return false;
  return !(viewer.kind === "manager" && (kind === "plan" || kind === "budget"));
}

// ---------- Duyệt code (OGS-323) ----------

/** 1 việc đang chờ duyệt code (nguồn: tab AI cần tôi — waiting-load.ts) + người chịu trách nhiệm duyệt + PR (bình luận Dev gửi PR cuối). */
export interface CodeReviewSource {
  /** Khoá dòng của tab AI cần tôi: "w:<id việc>" / "s:<id subtask>". */
  key: string;
  code: string;
  title: string;
  spaceName: string;
  href: string;
  /** Vào bước chờ duyệt code lúc nào. */
  since: Date;
  /** codeReviewResponsible của việc — null = không có ai (không hiện cho ai). */
  responsibleId: string | null;
  prs: readonly { repo: string; url: string }[];
}

/** id dòng Duyệt code: "code:w-<id>" / "code:s-<id>" (id gốc chỉ nhận chữ, số, "_", "-"). Khoá sai dạng → null. */
export function codeReviewItemId(key: string): string | null {
  const m = /^([ws]):([A-Za-z0-9_-]+)$/.exec(key);
  return m ? approvalItemId("code", `${m[1]}-${m[2]}`) : null;
}

/**
 * Dòng "Duyệt code" của người xem: chỉ việc mà người xem là người chịu trách nhiệm duyệt (đúng 1 người / việc — người khác, kể cả admin,
 * không thấy). Việc do Agent AI làm vẫn vào (khác Duyệt kết quả). Chưa có link PR → vẫn hiện, prUrl null.
 */
export function codeReviewItemsFor(viewerId: string, sources: readonly CodeReviewSource[]): ApprovalItem[] {
  const out: ApprovalItem[] = [];
  for (const s of sources) {
    if (!s.responsibleId || s.responsibleId !== viewerId) continue;
    const id = codeReviewItemId(s.key);
    if (!id) continue;
    out.push({
      id,
      kind: "code",
      reviewKind: "code_review",
      title: s.title,
      code: s.code,
      context: s.spaceName,
      level: null,
      submittedBy: null,
      submittedAt: s.since.toISOString(),
      href: s.href,
      canRequestChanges: true,
      prUrl: s.prs[0]?.url ?? null,
      prLinks: s.prs.map((p) => ({ repo: p.repo, url: p.url })),
    });
  }
  return out;
}

/** Việc / việc con của id gốc dòng Duyệt code ("w-<id>" / "s-<id>") — đầu vào của approveCode / requestCodeChanges. Sai dạng → null. */
export function codeReviewTargetOf(sourceId: string): { workItemId: string } | { subtaskId: string } | null {
  const m = /^([ws])-([A-Za-z0-9_-]+)$/.exec(sourceId);
  if (!m) return null;
  return m[1] === "w" ? { workItemId: m[2] } : { subtaskId: m[2] };
}

/** Khoá dòng tab "AI cần tôi xử lý" (nhóm chờ duyệt mã) của 1 dòng Duyệt code: "code:w-<id>" → "codeReview:w:<id>". Không phải → null. */
export function codeReviewAiKeyOf(itemId: string): string | null {
  const parsed = parseApprovalItemId(itemId);
  if (!parsed || parsed.kind !== "code") return null;
  const m = /^([ws])-(.+)$/.exec(parsed.sourceId);
  return m ? `codeReview:${m[1]}:${m[2]}` : null;
}

/** Kết quả gộp sau khi bấm Duyệt mã: còn đang gộp · đã gộp (Xong) · PR xung đột (bộ chạy trả về Dev) · đã sang bước khác. */
export type CodeMergeOutcome = "merging" | "merged" | "conflict" | "moved";

/**
 * Từ khối Duyệt code mới nhất của việc (getCodeReview — null = không còn ở bước có khối): gộp hỏng → conflict; ai:dang-gop → merging;
 * ai:xong → merged; còn chờ duyệt (vừa duyệt mà chưa đổi — hiếm) → merging; null → moved (quy trình sang bước người / agent sau duyệt).
 */
export function codeMergeOutcome(view: { state: string; mergeConflict: unknown } | null): CodeMergeOutcome {
  if (!view) return "moved";
  if (view.mergeConflict) return "conflict";
  if (view.state === "ai:xong") return "merged";
  return "merging";
}

/** Theo dõi kết quả gộp tối đa bao lâu sau Duyệt mã (bộ chạy gộp theo lượt) — quá hạn thì báo "xem kết quả trong việc". */
export const MERGE_TRACK_MAX_MS = 4 * 60_000;
export const MERGE_TRACK_POLL_MS = 6_000;

/**
 * Nút / chip "Chờ tôi duyệt" có hiện không (spec mục 8): CEO / Quản trị / Manager luôn thấy (0 vẫn hiện); người khác thấy khi có ít nhất 1
 * dòng — hoặc đang mở danh sách (duyệt xong dòng cuối không làm bảng / chip đang xem biến mất ngay).
 */
export function approvalsEntryVisible(f: { canApprove: boolean; count: number | null; active: boolean }): boolean {
  return f.canApprove || f.active || (f.count ?? 0) > 0;
}

// ---------- Dòng trả về + nhóm + đếm ----------

export interface ApprovalPerson {
  id: string;
  name: string;
}

export interface ApprovalItem {
  /** "<loại>:<id gốc>". */
  id: string;
  kind: ApprovalKind;
  /** Duyệt code / Duyệt kết quả (= reviewKindOf(kind)). */
  reviewKind: ReviewKind;
  title: string;
  /** Mã ngắn (việc: mã việc; báo giá: "v<n>"; phụ lục: số phụ lục; kế hoạch / ngân sách: kỳ). */
  code: string | null;
  /** Ngữ cảnh 1 dòng (khách · nhãn, space…). */
  context: string | null;
  /** 1 = bước Manager (việc: cấp 1), 2 = bước CEO (việc: cấp CEO). Duyệt code: null (không theo cấp). */
  level: ApprovalLevel | null;
  submittedBy: ApprovalPerson | null;
  /** ISO, null = không rõ. */
  submittedAt: string | null;
  /** Link mở chi tiết ở màn gốc. */
  href: string | null;
  /** Bước này có Trả sửa không (canRequestChangesAt). Duyệt code: có (góp ý cho Agent Dev). */
  canRequestChanges: boolean;
  /** Link PR đầu tiên — chỉ dòng Duyệt code, null = chưa có link PR (ẩn link). */
  prUrl: string | null;
  /** Mọi PR của lần Dev gửi cuối (việc nhiều repo); dòng Duyệt kết quả: []. */
  prLinks: { repo: string; url: string }[];
}

const kindOrder = (k: ApprovalKind) => APPROVAL_KINDS.indexOf(k);
const timeOf = (iso: string | null) => (iso ? new Date(iso).getTime() : Number.POSITIVE_INFINITY);

/** Xếp theo nhóm (thứ tự APPROVAL_KINDS), trong nhóm: trình sớm nhất trước, cùng lúc → theo tên. Bỏ dòng trùng id. */
export function sortApprovalItems(items: readonly ApprovalItem[]): ApprovalItem[] {
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
  return unique.sort(
    (a, b) => kindOrder(a.kind) - kindOrder(b.kind) || timeOf(a.submittedAt) - timeOf(b.submittedAt) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  );
}

export interface ApprovalGroup {
  kind: ApprovalKind;
  items: ApprovalItem[];
}

/** Nhóm theo loại (bỏ nhóm rỗng), giữ thứ tự APPROVAL_KINDS. */
export function groupApprovalItems(items: readonly ApprovalItem[]): ApprovalGroup[] {
  const sorted = sortApprovalItems(items);
  return APPROVAL_KINDS.map((kind) => ({ kind, items: sorted.filter((i) => i.kind === kind) })).filter((g) => g.items.length > 0);
}

/** Dữ liệu GET /approvals/mine: số đếm = đúng số dòng trả về (spec mục 7 / AC3). */
export function approvalList(items: readonly ApprovalItem[]): { count: number; items: ApprovalItem[] } {
  const sorted = sortApprovalItems(items);
  return { count: sorted.length, items: sorted };
}

/** Bỏ 1 dòng khỏi danh sách (sau Duyệt / Trả sửa thành công) — số giảm đúng 1. */
export function withoutItem(list: { count: number; items: readonly ApprovalItem[] }, id: string): { count: number; items: ApprovalItem[] } {
  return approvalList(list.items.filter((i) => i.id !== id));
}

// ---------- Lý do trả sửa ----------

/** Lý do trả sửa: bắt buộc, không rỗng sau khi bỏ khoảng trắng, tối đa 2000 ký tự (cùng luật Trả sửa của việc — OGS-153 / 172). */
export function parseChangeReason(raw: unknown): { value: string } | { error: string } {
  const text = typeof raw === "string" ? raw : "";
  const error = changeRequestReasonError(text);
  return error ? { error } : { value: text.trim() };
}

// ---------- Câu báo + mã HTTP ----------

/** Lỗi của lớp gộp, có mã HTTP riêng (khung /api/v1 đọc `httpStatus`). */
export class ApprovalError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const APPROVAL_MSG = {
  forbidden: "Bạn không có quyền xem mục chờ duyệt — chỉ CEO, Quản trị hoặc Manager",
  idInvalid: "Mã mục chờ duyệt không hợp lệ",
  stale: "Mục này đã được người khác xử lý hoặc đã đổi trạng thái — tải lại danh sách",
  noReturnStep: "Bước Duyệt để trình không có Trả sửa — mở chi tiết để sửa thẳng bản Nháp",
} as const;

/** Hành động audit_log khi trả sửa phụ lục / kế hoạch / ngân sách (báo giá ghi vào lịch sử khách, việc ghi bình luận "Yêu cầu sửa"). */
export const RETURN_LOG = {
  action: "request_changes",
} as const;

export const approvalForbidden = () => new ApprovalError(APPROVAL_MSG.forbidden, 403);
export const approvalIdInvalid = () => new ApprovalError(APPROVAL_MSG.idInvalid, 404);
export const approvalStale = () => new ApprovalError(APPROVAL_MSG.stale, 409);
export const approvalNoReturnStep = () => new ApprovalError(APPROVAL_MSG.noReturnStep, 422);
export const approvalBadRequest = (message: string) => new ApprovalError(message, 400);

// ---------- Thông báo khi trả sửa ----------

// i18n-ignore — nội dung thông báo lưu DB
export const APPROVAL_NOTICE = {
  returnedTitle: (title: string) => `Trả sửa: ${title}`.slice(0, 255),
  returnedMessage: (actor: string, reason: string) => `${actor} trả sửa. Lý do: ${reason}`.slice(0, 2000),
} as const;
