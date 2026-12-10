// Khối "Duyệt code" + "Bước người" của màn chi tiết việc trên Ogs OS App — THUẦN (không Prisma), test: review-model.test.ts.
// Đổi dữ liệu Web (CodeReviewView của actions/code-review.ts, HumanStepView của actions/human-step.ts) sang dạng gọn cho app
// + kiểm body các route POST. Hợp đồng: docs/MOBILE-API.md mục "Duyệt code + bước người" (app: arena-os-app
// src/features/work-item/review-types.ts phải khớp).

import { checkHeader, reviewBlockOf, type CheckRole, type CodeBlockAction, type CodeReviewView } from "@/lib/agent/code-review-view";
import { HUMAN_STEP_NOTE_MAX, RETURN_LABEL, type HumanStepReturnTo, type HumanStepView } from "@/lib/agent/human-step-model";
import { MERGE_CONFLICT_NOTICE } from "@/lib/agent/pipeline-chip";
import { MobileApiError } from "@/lib/mobile/api-error";
import type { MobileStatusDetail } from "@/lib/mobile/status-model";
import type { WorkItemStatus } from "@/lib/mobile/work-item-model";

/** Như NOTE_MAX của actions/code-review.ts (server action kiểm lại). */
export const REVIEW_NOTE_MAX = 2000;

/** waiting = chờ duyệt code, merging = đang gộp, merged = đã gộp (việc xong), conflict = gộp hỏng (Dev đang giải xung đột). */
export type MobileReviewPhase = "waiting" | "merging" | "merged" | "conflict";
export type MobileCheckResult = "pass" | "returned" | "other" | "pending";

export type MobileReviewCheck = {
  /** "review" | "uiux" | "tester" (bước dựng sẵn) hoặc "step:<tên bước tự thêm>". */
  key: string;
  label: string;
  result: MobileCheckResult;
  /** "Đạt" | "Trả về Dev" | "Chưa có" | từ khoá lạ của bộ chạy. */
  resultText: string;
  /** Nội dung kết quả (bỏ dòng tiêu đề); null = không có. */
  detail: string | null;
  at: string | null;
};

export type MobileReviewImage = { url: string; name: string; group: "uiux" | "tester" | "bot" | "attached" };
export type MobilePr = { repo: string; url: string };

export type MobileCodeReview = {
  phase: MobileReviewPhase;
  title: string;
  /** Nút của bước (app hiện mờ khi !canApprove). */
  actions: CodeBlockAction[];
  canApprove: boolean;
  prs: MobilePr[];
  checks: MobileReviewCheck[];
  images: MobileReviewImage[];
  /** Tiêu chí Tester chưa kiểm được — chỉ khi chờ duyệt; null = không có mục. */
  untested: string[] | null;
  mergeConflict: { notice: string; details: string[] } | null;
  noteMax: number;
};

export type MobileHumanStep = {
  stepId: string;
  title: string;
  instructions: string | null;
  doerName: string;
  designatedUnavailable: boolean;
  since: string | null;
  canAct: boolean;
  returnOptions: { to: HumanStepReturnTo; label: string; enabled: boolean }[];
  prs: MobilePr[];
  noteMax: number;
};

/** GET .../review và kết quả mọi POST .../review/*, .../human-step/*. */
export type MobileReviewPayload = {
  /** Trạng thái việc sau thao tác (Yêu cầu sửa tiếp: Xong → Đang làm; duyệt khi quy trình tắt bước gộp: → Xong). */
  status: WorkItemStatus;
  /** Đủ 6 trạng thái (OGS-84). */
  statusDetail: MobileStatusDetail;
  codeReview: MobileCodeReview | null;
  humanStep: MobileHumanStep | null;
};

const CHECK_LABEL: Record<CheckRole, string> = { review: "Review code", uiux: "Giao diện (UI/UX)", tester: "Kiểm thử" };
const CHECK_ORDER: readonly CheckRole[] = ["review", "uiux", "tester"];
const KIND_RESULT: Record<string, { result: MobileCheckResult; text: string }> = {
  "ĐẠT": { result: "pass", text: "Đạt" },
  "TRẢ VỀ": { result: "returned", text: "Trả về Dev" },
};
const PENDING = { result: "pending", resultText: "Chưa có", detail: null, at: null } as const;

function toCheck(key: string, label: string, check: { text: string; at: string } | undefined): MobileReviewCheck {
  if (!check) return { key, label, ...PENDING };
  const kind = checkHeader(check.text).kind;
  const known = kind ? KIND_RESULT[kind] : undefined;
  const detail = check.text.split("\n").slice(1).join("\n").trim();
  return {
    key,
    label,
    result: known?.result ?? "other",
    resultText: known?.text ?? (kind || "Đã có kết quả"),
    detail: detail || null,
    at: check.at,
  };
}

function imageGroup(img: CodeReviewView["images"][number]): MobileReviewImage["group"] {
  if (!img.byBot) return "attached";
  return img.botRole ?? "bot";
}

function phaseOf(view: CodeReviewView): MobileReviewPhase {
  if (view.mergeConflict) return "conflict";
  if (view.state === "ai:dang-gop") return "merging";
  if (view.state === "ai:xong") return "merged";
  return "waiting";
}

/** null = việc không ở bước có khối Duyệt code (như reviewBlockOf của Web). */
export function toMobileCodeReview(view: CodeReviewView): MobileCodeReview | null {
  const block = reviewBlockOf(view);
  if (!block) return null;
  const phase = phaseOf(view);
  // Gộp hỏng: kết quả kiểm / ảnh của lần trước không còn đúng → ẩn (như Web).
  const showResults = phase !== "conflict";
  return {
    phase,
    title: block.title,
    actions: block.actions,
    canApprove: view.canApprove,
    prs: view.prs,
    checks: showResults
      ? [
          ...CHECK_ORDER.map((role) => toCheck(role, CHECK_LABEL[role], view.checks.find((c) => c.role === role))),
          ...view.stepChecks.map((c) => toCheck(`step:${c.title}`, c.title, c)),
        ]
      : [],
    images: showResults ? view.images.map((img) => ({ url: img.url, name: img.name, group: imageGroup(img) })) : [],
    untested: phase === "waiting" ? view.untested : null,
    mergeConflict: view.mergeConflict ? { notice: MERGE_CONFLICT_NOTICE, details: view.mergeConflict.details } : null,
    noteMax: REVIEW_NOTE_MAX,
  };
}

export function toMobileHumanStep(view: HumanStepView): MobileHumanStep {
  return {
    stepId: view.stepId,
    title: view.title,
    instructions: view.instructions?.trim() ? view.instructions : null,
    doerName: view.doerName,
    designatedUnavailable: view.designatedUnavailable,
    since: view.since,
    canAct: view.canAct,
    returnOptions: (["dev", "po"] as const).map((to) => ({ to, label: RETURN_LABEL[to], enabled: to === "po" || view.canReturnToDev })),
    prs: view.prs,
    noteMax: HUMAN_STEP_NOTE_MAX,
  };
}

// ---- Body các route POST ----

const STEP_ERROR = "Bước không hợp lệ — tải lại";

function bad(message: string): MobileApiError {
  return new MobileApiError(400, message);
}

function optionalText(value: unknown, max: number, tooLong: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw bad("Dữ liệu gửi lên không hợp lệ");
  const text = value.trim();
  if (text.length > max) throw bad(tooLong);
  return text || null;
}

function requiredText(value: unknown, max: number, empty: string, tooLong: string): string {
  const text = optionalText(value, max, tooLong);
  if (!text) throw bad(empty);
  return text;
}

function stepOf(body: Record<string, unknown>): string {
  const step = body.step;
  if (typeof step !== "string" || !step.trim() || step.length > 40) throw bad(STEP_ERROR);
  return step.trim();
}

/** `{ note }` của Yêu cầu sửa / Yêu cầu sửa tiếp: bắt buộc 1–2000 ký tự. */
export function parseReviewNote(body: Record<string, unknown>): string {
  return requiredText(body.note, REVIEW_NOTE_MAX, "Ghi rõ cần Agent Dev sửa gì", `Góp ý tối đa ${REVIEW_NOTE_MAX} ký tự`);
}

/** `{ step, note? }` của Xong bước người. */
export function parseHumanStepComplete(body: Record<string, unknown>): { step: string; note: string | null } {
  return { step: stepOf(body), note: optionalText(body.note, HUMAN_STEP_NOTE_MAX, `Ghi chú tối đa ${HUMAN_STEP_NOTE_MAX} ký tự`) };
}

/** `{ step, to: "dev" | "po", note }` của Trả lại bước người. */
export function parseHumanStepReturn(body: Record<string, unknown>): { step: string; to: HumanStepReturnTo; note: string } {
  const step = stepOf(body);
  if (body.to !== "dev" && body.to !== "po") throw bad("Chọn trả lại cho Dev hoặc PO");
  const note = requiredText(body.note, HUMAN_STEP_NOTE_MAX, "Ghi rõ cần sửa gì", `Ghi chú tối đa ${HUMAN_STEP_NOTE_MAX} ký tự`);
  return { step, to: body.to, note };
}
