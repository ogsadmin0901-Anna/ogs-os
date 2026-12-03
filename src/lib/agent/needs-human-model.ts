// Báo người khi việc sang "Cần người" (ai:can-nguoi): chọn ai nhận thông báo. THUẦN — có test.
// Người phụ trách của việc (subtask: của subtask, trống thì của việc cha) luôn được báo trước. Còn lại: việc trong dự án → PIC dự án; riêng việc CHƯA vào làm đang bị plan giữ
// (việc PO đề xuất chưa duyệt / cần sửa / đã bỏ, hoặc Epic cha như vậy — PO đánh dấu quá sức Dev lúc đề xuất) → không báo (trang dự án
// đã hiện nhãn "Cần người" trên dòng chờ duyệt) — tới lúc người DUYỆT việc đó mới báo (src/actions/project-plan.ts, actorId null);
// việc đã vào làm mà kẹt vẫn báo;
// việc lẻ (không thuộc dự án) / dự án chưa có PIC → người tạo việc, không thì người được giao. Không bao giờ báo bot / chính người đổi.

import { isDeliveryStarted } from "@/lib/agent/direct-assign";
import type { AiState } from "@/lib/agent/pipeline";

export interface PersonFact {
  id: string;
  isAgent: boolean;
}

export interface NeedsHumanFacts {
  /** Người phụ trách hiệu lực (work_item.managerId / subtask.managerId → của việc cha). Không truyền = chưa chọn. */
  manager?: PersonFact | null;
  /** Dự án của Epic cha (null = việc lẻ). planHeld = việc đang bị plan giữ (isHeldByPlan — việc / Epic cha chờ duyệt, cần sửa, đã bỏ). */
  project: { owner: PersonFact | null; planHeld: boolean } | null;
  reporter: PersonFact | null;
  assignee: PersonFact | null;
  /**
   * Người (bot) vừa chuyển việc sang "Cần người" — không báo chính họ. null = không loại ai: người vừa DUYỆT việc PO đề xuất còn nhãn
   * "Cần người" (lúc PO gắn nhãn việc còn chờ duyệt nên chưa báo) cũng có thể chính là người phải xử lý.
   */
  actorId: string | null;
  /** Nhãn ngay trước khi kẹt (null = chưa vào dây chuyền). */
  from: AiState | null;
}

const isHumanOtherThan = (p: PersonFact | null, actorId: string | null): p is PersonFact => p !== null && !p.isAgent && p.id !== actorId;

/** id người nhận thông báo, null = không báo ai. */
export function needsHumanRecipient(f: NeedsHumanFacts): string | null {
  if (f.project?.planHeld && !isDeliveryStarted(f.from)) return null;
  const order = [f.manager ?? null, f.project?.owner ?? null, f.reporter, f.assignee];
  return order.find((p) => isHumanOtherThan(p, f.actorId))?.id ?? null;
}
