"use client";

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { isOwnedBy } from "@/lib/space-decision";
import { OWN_PERMISSION, type SpacePermission } from "@/lib/space-permissions";

// Quyền HIỆU LỰC của người xem trong space đang mở (getSpaceAccess — vai trò + quyền ngầm; ADMIN / Owner = mọi quyền),
// do layout /spaces/[spaceId] nạp 1 lần và cung cấp cho mọi tab. Chỉ để ẨN / KHOÁ nút ghi — server vẫn là nơi quyết định
// (mọi server action tự kiểm lại).

interface SpacePermissionsValue {
  spaceId: string;
  /** Người đang xem — để biết 1 đối tượng có phải "của mình" không (useSpaceCanOn). */
  userId: string | null;
  permissions: ReadonlySet<SpacePermission>;
}

const SpacePermissionsContext = createContext<SpacePermissionsValue | null>(null);

export function SpacePermissionsProvider({
  spaceId,
  userId = null,
  permissions,
  children,
}: {
  spaceId: string;
  userId?: string | null;
  permissions: readonly SpacePermission[];
  children: ReactNode;
}) {
  const value = useMemo(() => ({ spaceId, userId, permissions: new Set(permissions) }), [spaceId, userId, permissions]);
  return <SpacePermissionsContext.Provider value={value}>{children}</SpacePermissionsContext.Provider>;
}

/** Người tạo / được giao / phụ trách của 1 đối tượng (work item, subtask, bug, test case, feedback…). */
export interface ItemOwners {
  reporterId?: string | null;
  assigneeId?: string | null;
  ownerId?: string | null;
  createdById?: string | null;
}

/** Ngữ cảnh quyền dùng được cho `spaceId` (null = ngoài trang space / space khác → không biết, không chặn). */
function useKnownContext(spaceId?: string | null): SpacePermissionsValue | null {
  const ctx = useContext(SpacePermissionsContext);
  return ctx !== null && (!spaceId || spaceId === ctx.spaceId) ? ctx : null;
}

/**
 * `can(key)` — người xem có quyền `key` trong space đang mở không. Trả true (không chặn gì, server tự kiểm) khi:
 *  - component dùng ngoài trang space (không có provider — vd panel ở My tasks, trang /bugs);
 *  - `spaceId` truyền vào khác space của provider (vd mở item liên kết ở space khác) — không biết quyền ở đó.
 * Sửa / xoá 1 đối tượng cụ thể: dùng useSpaceCanOn (phân biệt "của mình" / "của người khác").
 */
export function useSpaceCan(spaceId?: string | null): (key: SpacePermission) => boolean {
  const ctx = useKnownContext(spaceId);
  return useCallback((key: SpacePermission) => !ctx || ctx.permissions.has(key), [ctx]);
}

/** Id người đang xem trong space đang mở (null = ngoài trang space / space khác / không rõ). */
export function useSpaceViewerId(spaceId?: string | null): string | null {
  return useKnownContext(spaceId)?.userId ?? null;
}

/**
 * `canOn(key, ...owners)` — quyền `key` trên MỘT đối tượng có chủ (như decideOwnedAccess của server): có `key` (vd
 * "issue.edit" = "Sửa việc của người khác") là được; không thì cần quyền "của mình" (OWN_PERMISSION, vd
 * "issue.edit_own") VÀ người xem là reporter / assignee / owner / createdBy của MỘT trong các `owners` (subtask: truyền
 * cả subtask lẫn việc cha). Key không có cặp "của mình" → như useSpaceCan. Ngoài trang space → true như useSpaceCan.
 */
export function useSpaceCanOn(
  spaceId?: string | null,
): (key: SpacePermission, ...owners: (ItemOwners | null | undefined)[]) => boolean {
  const ctx = useKnownContext(spaceId);
  return useCallback(
    (key: SpacePermission, ...owners: (ItemOwners | null | undefined)[]) => {
      if (!ctx || ctx.permissions.has(key)) return true;
      const own = OWN_PERMISSION[key];
      if (!own || !ctx.permissions.has(own) || !ctx.userId) return false;
      const ids = owners.flatMap((o) => (o ? [o.reporterId, o.assigneeId, o.ownerId, o.createdById] : []));
      return isOwnedBy(ctx.userId, ...ids);
    },
    [ctx],
  );
}
