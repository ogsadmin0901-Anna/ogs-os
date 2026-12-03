// Ma trận vai trò × quyền của trang Cài đặt space → Vai trò & phân quyền (docs/SPACE-ROLES.md). Module thuần (client
// dùng): bật / tắt ô, chọn / bỏ cả nhóm của 1 cột, bản nháp chưa lưu theo vai trò. Server vẫn chuẩn hoá lại khi lưu
// (normalizeRolePermissions) — ở đây chỉ giữ đúng tập quyền người dùng đang tick.

/** Bản nháp chưa lưu: roleKey → toàn bộ quyền của vai trò đó (như sẽ gửi cho updateRolePermissions). */
export type RoleDrafts = Readonly<Record<string, readonly string[]>>;

/** Hai danh sách quyền có cùng tập key (không xét thứ tự / trùng lặp). */
export function samePermissions(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  if (left.size !== right.size) return false;
  for (const key of left) if (!right.has(key)) return false;
  return true;
}

function withLocked(keys: Iterable<string>, locked: readonly string[]): string[] {
  return [...new Set([...keys, ...locked])];
}

/** Bật (`on`) / tắt 1 quyền. Quyền khoá (`locked`, vd "space.view") luôn còn. Trả mảng mới. */
export function togglePermission(current: readonly string[], key: string, on: boolean, locked: readonly string[]): string[] {
  const next = new Set(current);
  if (on) next.add(key);
  else if (!locked.includes(key)) next.delete(key);
  return withLocked(next, locked);
}

/** Chọn (`on`) / bỏ mọi quyền của 1 nhóm cho 1 vai trò; quyền ngoài nhóm giữ nguyên, quyền khoá luôn còn. */
export function setGroupPermissions(
  current: readonly string[],
  groupKeys: readonly string[],
  on: boolean,
  locked: readonly string[],
): string[] {
  const next = new Set(current);
  for (const key of groupKeys) {
    if (on) next.add(key);
    else if (!locked.includes(key)) next.delete(key);
  }
  return withLocked(next, locked);
}

/** Trạng thái chọn của 1 nhóm trong 1 cột (bỏ qua quyền khoá). Nhóm chỉ có quyền khoá → "all". */
export function groupSelection(
  current: readonly string[],
  groupKeys: readonly string[],
  locked: readonly string[],
): "all" | "some" | "none" {
  const editable = groupKeys.filter((key) => !locked.includes(key));
  if (editable.length === 0) return "all";
  const has = new Set(current);
  const count = editable.filter((key) => has.has(key)).length;
  if (count === editable.length) return "all";
  return count === 0 ? "none" : "some";
}

/** Ghi bản nháp của 1 vai trò; trùng bản đã lưu → bỏ nháp (không còn "chưa lưu"). Trả object mới. */
export function applyRoleDraft(drafts: RoleDrafts, roleKey: string, next: readonly string[], saved: readonly string[]): RoleDrafts {
  const rest = Object.fromEntries(Object.entries(drafts).filter(([key]) => key !== roleKey));
  return samePermissions(next, saved) ? rest : { ...rest, [roleKey]: [...next] };
}

/** Key các vai trò đang có thay đổi chưa lưu (theo thứ tự `roles`); nháp của vai trò không còn tồn tại bị bỏ qua. */
export function dirtyRoleKeys(roles: readonly { key: string; permissions: readonly string[] }[], drafts: RoleDrafts): string[] {
  return roles.filter((role) => drafts[role.key] && !samePermissions(drafts[role.key], role.permissions)).map((role) => role.key);
}
