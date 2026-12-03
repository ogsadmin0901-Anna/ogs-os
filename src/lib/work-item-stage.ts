// Giai đoạn QUYẾT ĐỊNH của 1 work item, dùng cho Roadmap (và sau này mọi chỗ đếm tiến độ): đã quyết định làm / chưa
// quyết định / để sau / không làm. Đọc giai đoạn CHỈ qua file này — nơi dùng không đọc thẳng cột intake hay status.
// Nguồn: WorkItem.intake (src/lib/intake.ts): PROPOSED "Cần quyết định" + NEXT "Tiếp theo" = chưa quyết định (chưa vào
// Backlog), LATER = để sau, DECLINED = không làm, ACCEPTED "Làm ngay" = đã quyết định (đã vào Backlog).
// Module THUẦN (client + server): chỉ import KIỂU từ @prisma/client.

import type { Prisma, WorkItemIntake } from "@prisma/client";
import { discoveryPath } from "@/lib/intake";

export type WorkItemStage = "committed" | "undecided" | "deferred" | "declined";

/** Cột các predicate đọc — spread vào select của mọi truy vấn cần biết giai đoạn. */
export const STAGE_SELECT = { intake: true } as const satisfies Prisma.WorkItemSelect;

export interface StageFields {
  intake: WorkItemIntake;
}

/** Giai đoạn đã có dữ liệu thật (cột intake) → UI hiện nút "Chưa quyết định". */
export const STAGE_ENABLED = true;

export const isDeclined = (item: StageFields): boolean => item.intake === "DECLINED";
/** Cần quyết định hoặc Tiếp theo: còn ở Discovery, sẽ cân nhắc / làm sớm. */
export const isUndecided = (item: StageFields): boolean => item.intake === "PROPOSED" || item.intake === "NEXT";
/** Để sau: còn ở Discovery, không làm trong thời gian tới. */
export const isDeferred = (item: StageFields): boolean => item.intake === "LATER";

export function stageOf(item: StageFields): WorkItemStage {
  if (isDeclined(item)) return "declined";
  if (isUndecided(item)) return "undecided";
  if (isDeferred(item)) return "deferred";
  return "committed";
}

/** Chưa quyết định / để sau (= còn ở Discovery): không vẽ thanh, không tính tiến độ, chỉ đếm "+N trong Discovery". */
export const isPendingStage = (stage: WorkItemStage): boolean => stage === "undecided" || stage === "deferred";

export const STAGE_LABEL: Record<WorkItemStage, string> = {
  committed: "Làm ngay",
  undecided: "Chưa quyết định",
  deferred: "Để sau",
  declined: "Không làm",
};

/** Tab Discovery của space (nơi quyết định các mục còn ở Discovery). */
export function discoveryHref(spaceId: string): string | null {
  return spaceId ? discoveryPath(spaceId) : null;
}
