import "server-only";
import { db } from "@/lib/db";
import { getAgentUserIds } from "@/lib/system-users-server";
import { workItemOpenHref } from "./my-work-item-model";

// OGS-242: link của thông báo TRONG Ogs OS về 1 việc (giao việc, đến lượt duyệt, duyệt / trả sửa, nhắc hạn, bình luận): Task không giao
// Agent AI → màn việc gọn của người làm (/my-work/<id>); loại khác / việc của Agent AI → trang việc trong không gian (như cũ). Link gửi ra
// ngoài (Google Calendar, tin nhắn agent…) KHÔNG dùng hàm này. Việc không thuộc space → null (như cũ).
export async function workerItemLink(spaceId: string | null | undefined, workItemId: string): Promise<string | null> {
  if (!spaceId) return null;
  const [row, agentIds] = await Promise.all([
    db.workItem.findUnique({
      where: { id: workItemId },
      select: { assigneeId: true, workItemType: { select: { name: true } }, space: { select: { key: true } } },
    }),
    getAgentUserIds(),
  ]);
  return workItemOpenHref({
    spaceId,
    workItemId,
    // OGS-381: việc space FIN → trang việc trong khung Báo cáo & Tài chính (Chuông).
    spaceKey: row?.space?.key ?? null,
    typeName: row?.workItemType?.name ?? null,
    assigneeIsAgent: !!row?.assigneeId && agentIds.has(row.assigneeId),
  });
}
