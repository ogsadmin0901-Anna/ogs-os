"use client";

import { useMemo, useState } from "react";
import { applyRoleDraft, dirtyRoleKeys, type RoleDrafts } from "@/lib/space-role-matrix";
import { changedCellCount, type MatrixGroup } from "./matrix-model";

export interface DraftRole {
  key: string;
  permissions: readonly string[];
}

/**
 * Nháp ma trận theo vai trò (roleKey → toàn bộ quyền như sẽ gửi). Trùng bản đã lưu → bỏ nháp. Đếm số ô đã đổi để hiện ở
 * thanh "Thay đổi chưa lưu".
 */
export function useRoleDrafts(roles: readonly DraftRole[], groups: readonly MatrixGroup[]) {
  const [drafts, setDrafts] = useState<RoleDrafts>({});
  const savedByKey = useMemo(() => new Map(roles.map((role) => [role.key, role.permissions])), [roles]);
  const dirtyKeys = useMemo(() => dirtyRoleKeys(roles, drafts), [roles, drafts]);
  const dirtySet = useMemo(() => new Set(dirtyKeys), [dirtyKeys]);
  const changeCount = useMemo(
    () => dirtyKeys.reduce((sum, key) => sum + changedCellCount(groups, drafts[key] ?? [], savedByKey.get(key) ?? []), 0),
    [dirtyKeys, drafts, groups, savedByKey],
  );

  const saved = (key: string): readonly string[] => savedByKey.get(key) ?? [];
  const current = (key: string): readonly string[] => drafts[key] ?? saved(key);
  const setRole = (key: string, next: readonly string[]) => setDrafts((prev) => applyRoleDraft(prev, key, next, saved(key)));

  return { drafts, setDrafts, dirtyKeys, dirtySet, changeCount, current, saved, setRole };
}
