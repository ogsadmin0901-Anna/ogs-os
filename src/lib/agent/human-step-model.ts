// Bước NGƯỜI tự thêm của quy trình (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 8): dữ liệu khung trên panel
// việc, câu bình luận khi bấm Xong / Trả lại, chữ chip trạng thái của 2 trạng thái chung. THUẦN — có test (human-step-model.test.ts),
// client lẫn server dùng. Server action: src/actions/human-step.ts.

import { AI_STATES } from "@/lib/agent/pipeline";
import { CHECK_ROLE_LABEL, type CheckRole } from "@/lib/agent/workflow-model";

export const HUMAN_STEP_NOTE_MAX = 2000;

/**
 * Trả lại về: Dev sửa code (ai:dang-code) / PO sửa lại yêu cầu (ai:dev-cho-tra-loi — bộ chạy PO đã nhận trạng thái này: đọc ghi chú
 * người mới nhất, sửa yêu cầu rồi giao lại ai:dang-code).
 */
export type HumanStepReturnTo = "dev" | "po";
export const RETURN_LABEL: Record<HumanStepReturnTo, string> = { dev: "Dev sửa code", po: "PO sửa lại yêu cầu" };

export interface HumanStepView {
  stepId: string;
  title: string;
  instructions: string;
  /** Người làm bước: tên người được chỉ định, hoặc "Người phụ trách việc". */
  doerName: string;
  /** Người được chỉ định đã khoá tài khoản → đang rơi về người phụ trách việc. */
  designatedUnavailable: boolean;
  /** Vào bước lúc nào (ISO); null = không rõ. */
  since: string | null;
  /** Người xem bấm được Xong / Trả lại. */
  canAct: boolean;
  /** Quy trình bật bước Code → "Dev sửa code" chọn được (mặc định). */
  canReturnToDev: boolean;
  prs: { repo: string; url: string }[];
}

/** "✅ Người test tay — xong (Bình)" + ghi chú (nếu có) ở dòng sau. */
export function humanStepDoneComment(title: string, actor: string, note: string | null): string {
  const head = `✅ ${title} — xong (${actor})`;
  const body = note?.trim();
  return body ? `${head}\n${body}` : head;
}

/** "↩️ Trả lại cho PO — Người test tay: <ghi chú>" (Dev / PO đọc như góp ý người — bình luận người mới nhất). */
export function humanStepReturnComment(title: string, to: HumanStepReturnTo, note: string): string {
  return `↩️ Trả lại cho ${to === "po" ? "PO" : "Dev"} — ${title}: ${note.trim()}`;
}

/** Bước việc đang đứng (2 trạng thái chung) cho chip: tên bước + ai làm. */
export interface PointerStepInfo {
  title: string;
  /** Bước người: tên người làm ("Bình" / "Người phụ trách việc"). */
  doerName?: string | null;
  /** Bước agent: kiểu agent. */
  role?: CheckRole | null;
}

/**
 * Chữ chip của 2 trạng thái chung: ai:cho-nguoi → "Chờ Bình — Người test tay"; ai:cho-buoc-agent → "Agent UI/UX — Marketing duyệt nội
 * dung". Trạng thái khác / thiếu bước → null (chip dùng chữ mặc định).
 */
export function pointerChipText(state: string | null | undefined, step: PointerStepInfo | null | undefined): string | null {
  if (!step) return null;
  if (state === AI_STATES.HUMAN_STEP) return `Chờ ${step.doerName || "người"} — ${step.title}`;
  if (state === AI_STATES.AGENT_STEP) return `${step.role ? CHECK_ROLE_LABEL[step.role] : "Agent"} — ${step.title}`;
  return null;
}
