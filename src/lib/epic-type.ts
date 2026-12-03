import { db } from "@/lib/db";

// KHÔNG đặt trong file "use server": export ở đó thành server action public, gọi được không cần auth.

export const EPIC_TYPE_NAME = "Epic";

export const EPIC_TYPE_DEFAULTS = {
  name: EPIC_TYPE_NAME,
  icon: "⚡",
  color: "#8b5cf6",
  workflowStatuses: JSON.stringify(["TODO", "IN_PROGRESS", "DONE"]),
} as const;

/**
 * Lấy (hoặc tạo nếu thiếu) loại "Epic" của space. Space tạo qua UI trước đây chỉ có
 * Story/Task/Bug → tạo epic báo "Epic work type not found". Upsert trên @@unique([spaceId, name])
 * nên gọi đồng thời vẫn chỉ ra 1 bản ghi. Caller phải tự kiểm quyền trước khi gọi.
 */
export async function ensureEpicType(spaceId: string): Promise<{ id: string }> {
  return db.workItemType.upsert({
    where: { spaceId_name: { spaceId, name: EPIC_TYPE_NAME } },
    create: { ...EPIC_TYPE_DEFAULTS, sortOrder: 0, spaceId },
    update: {},
    select: { id: true },
  });
}
