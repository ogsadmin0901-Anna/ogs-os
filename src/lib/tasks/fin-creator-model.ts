import type { Prisma } from "@prisma/client";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { FINANCE_SPACE_KEY, isFinanceSpace } from "@/lib/tasks/task-area-model";

// OGS-235 — vai Tài chính (Finance / Tài chính & Nhân sự — v63_fin / v63_finppl, không phải CEO / Admin) TỰ TẠO việc Không gian Finance ở
// space HR & FIN dù KHÔNG là thành viên space (PO chốt 24/12, giả định G1). Chỉ mở đúng phần "việc mình tạo":
//   - tạo việc Finance ở space HR & FIN (Người làm chỉ được là chính mình nếu mình không là thành viên; người khác vẫn phải là thành viên);
//   - xem + sửa đúng việc mình tạo (Không gian Finance, space HR & FIN) — kể cả đổi Người làm sang thành viên space;
//   - KHÔNG xem việc của người khác trong space, KHÔNG thấy space ở menu, KHÔNG xoá / quản trị space. Việc People (HR) giữ luật cũ.
// "Space HR & FIN" ở đây = space nhận việc Finance: loại HR & FIN HOẶC space Finance (mã FIN) dù loại gì (lỗi 1 — space FIN thật loại CRM).
// Agent / MCP không bao giờ được (luật HR & FIN — OGS-148). Luật THUẦN (không import db) — test: fin-creator-model.test.ts.
// Nơi dùng: create-task-core.ts (listAreaSpaces / planTaskCore), work-item-create.ts, work-item-access.ts (readableWorkItemWhere,
// workItemDeniedReason), hr-fin-model.ts (hrFinVisibilityWhere), actions/work-items.ts (đổi Người làm), layout + trang chi tiết việc.

/** Loại space HR & FIN (giữ chuỗi ở đây để file này không phụ thuộc hr-fin-model — tránh vòng import). */
const HR_FIN = "HR_FIN";

/** Người xem có nhóm Tài chính theo bảng quyền V6.3 (không phải CEO / Admin — phạm vi "all" không cần ngoại lệ này). */
export function isFinCreatorScope(scope: WorkViewScope | null | undefined): boolean {
  return scope?.kind === "limited" && scope.groups.includes("finance");
}

/**
 * Điều kiện Prisma: việc Không gian Finance do `userId` tạo, thuộc space HR & FIN hoặc space Finance (mã FIN). Gộp bằng OR với điều kiện
 * "là thành viên space".
 */
export function finCreatorItemWhere(userId: string): Prisma.WorkItemWhereInput {
  return {
    reporterId: userId,
    area: "FINANCE",
    space: { OR: [{ type: HR_FIN }, { key: { equals: FINANCE_SPACE_KEY, mode: "insensitive" } }] },
  };
}

/** Quyền space (đã quy về key — resolveSpacePermission) mở cho người tạo không là thành viên: xem, sửa việc của mình. Không xoá / quản trị. */
export const FIN_CREATOR_KEYS: readonly string[] = ["space.view", "issue.edit", "issue.edit_own"];

/** Quyền space gửi xuống giao diện khi người tạo (không là thành viên) mở chi tiết việc của mình — để mở ô sửa "việc của mình". */
export const FIN_CREATOR_UI_PERMISSIONS = ["space.view", "issue.edit_own"] as const;

export interface FinCreatorItemFacts {
  viewerId: string;
  /** Người xem có nhóm Tài chính (isFinCreatorScope) và không phải agent / MCP. */
  finCreator: boolean;
  /** Loại space của việc. */
  spaceType: string | null | undefined;
  /** Mã space của việc (space Finance mã FIN nhận việc Finance dù loại gì). */
  spaceKey?: string | null;
  reporterId: string | null | undefined;
  area: string | null | undefined;
}

/** Việc này là "việc Finance mình tạo ở space HR & FIN" của người xem có nhóm Tài chính. */
export function isOwnFinCreatorItem(f: FinCreatorItemFacts): boolean {
  return f.finCreator && isFinanceSpace({ type: f.spaceType, key: f.spaceKey }) && f.area === "FINANCE" && !!f.reporterId && f.reporterId === f.viewerId;
}

/** Người tạo (không là thành viên) được làm `permissionKey` trên việc Finance mình tạo không. */
export function finCreatorAllows(f: FinCreatorItemFacts, permissionKey: string): boolean {
  return isOwnFinCreatorItem(f) && FIN_CREATOR_KEYS.includes(permissionKey);
}

/**
 * Người làm / người được nhắc là chính người tạo — không cần là thành viên space (người tạo được tạo việc mà không vào space). Người khác
 * vẫn phải là thành viên (nếu không họ không xem được việc) — nơi gọi kiểm như cũ.
 */
export function isSelf(viewerId: string, userId: string | null | undefined): boolean {
  return !!userId && userId === viewerId;
}

/** Bỏ chính người tạo khỏi danh sách người (để kiểm thành viên phần còn lại) — trả [phần còn lại, có mình không]. */
export function withoutSelf(viewerId: string, ids: readonly string[] | undefined): { others: string[] | undefined; hadSelf: boolean } {
  if (!ids) return { others: undefined, hadSelf: false };
  const others = ids.filter((id) => id !== viewerId);
  return { others, hadSelf: others.length !== ids.length };
}

/**
 * Trang chi tiết việc dưới space: "/spaces/<spaceId>/work-items/<itemId>" (không gồm trang con như /spec) → itemId; đường dẫn khác → null.
 * Layout space dùng để chỉ mở đúng trang chi tiết việc cho người tạo không là thành viên (mọi tab khác của space vẫn chặn).
 */
export function workItemIdOfSpacePath(path: string | null | undefined, spaceId: string): string | null {
  if (!path) return null;
  const prefix = `/spaces/${spaceId}/work-items/`;
  if (!path.startsWith(prefix)) return null;
  const rest = path.slice(prefix.length).replace(/\/+$/, "");
  return /^[A-Za-z0-9_-]{1,64}$/.test(rest) ? rest : null;
}
