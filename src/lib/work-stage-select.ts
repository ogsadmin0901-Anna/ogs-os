import type { Prisma } from "@prisma/client";
import { AI_LABEL_PREFIX } from "@/lib/agent/pipeline";
import { workStageOf, type WorkStageView } from "@/lib/work-stage-model";

// Phần select Prisma để tính giai đoạn của việc (lib/work-stage-model.ts): nhãn ai:* + các lần gộp (work_item_merge). Danh sách việc
// (getWorkItems, API điện thoại, MCP, Việc của tôi) thêm STAGE_SELECT rồi gọi stageOfRow.

export const STAGE_SELECT = {
  labels: { where: { name: { startsWith: AI_LABEL_PREFIX } }, select: { name: true } },
  merges: { select: { releasedAt: true } },
} satisfies Prisma.WorkItemSelect;

export function stageOfRow(row: {
  status: string;
  labels: ReadonlyArray<{ name: string }>;
  merges: ReadonlyArray<{ releasedAt: Date | null }>;
}): WorkStageView | null {
  return workStageOf({ status: row.status, labelNames: row.labels.map((l) => l.name), merges: row.merges });
}
