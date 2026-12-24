import { checklistCompletesParent, type ChecklistEntry } from "@/lib/checklist-auto-done";

// OGS-239 (Anna chốt 24/12 — đảo quyết định 03/11): KHÔNG còn tự đóng việc cha khi mọi việc con (checklist) xong — ở mọi màn, kể cả đổi
// trạng thái qua API / agent. Tick xong việc con cuối cùng → hỏi "Đóng luôn việc cha?" (Có / Không); chỉ đóng khi người bấm Có (đóng bằng
// updateWorkItem như mọi lối đổi trạng thái). Luật THUẦN — có test (parent-close-model.test.ts). Máy chủ: src/lib/parent-close.ts.

/** Việc cha có thể đóng — lệnh tick trả kèm để giao diện hiện hộp hỏi. */
export interface ParentCloseOffer {
  id: string;
  title: string;
}

export interface ParentCloseInput {
  /** Trạng thái việc con TRƯỚC khi tick. */
  childBefore: string;
  /** Trạng thái việc con SAU khi tick. */
  childAfter: string;
  parentStatus: string;
  /** Checklist của việc cha đọc SAU khi tick (tính cả việc con vừa đổi). */
  subtasks: readonly ChecklistEntry[];
  /** Người tick có quyền sửa việc cha. */
  canEditParent: boolean;
}

/**
 * Hỏi "Đóng luôn việc cha?" khi: việc con vừa chuyển sang Hoàn thành (không phải mở lại / đổi khác), mọi việc con của cha đã xong,
 * việc cha chưa Hoàn thành / Đã huỷ, và người tick sửa được việc cha. Còn lại → không hỏi, việc cha giữ nguyên.
 */
export function shouldOfferParentClose(input: ParentCloseInput): boolean {
  if (input.childAfter !== "DONE" || input.childBefore === "DONE") return false;
  if (!input.canEditParent) return false;
  return checklistCompletesParent(input.parentStatus, input.subtasks);
}
