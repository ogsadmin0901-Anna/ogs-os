// Luật quyền Goal (2026-10-23) — THUẦN (không DB, không session): server (src/lib/goal-access.ts), component client và
// test (goal-rules.test.ts) dùng CHUNG một công thức → nút trên UI không lệch với kiểm tra ở server.
//
// "Của mình" = mình là PIC (Goal.ownerId) HOẶC người tạo (Goal.createdById).
//   - Goal không có cả PIC lẫn người tạo (user đã bị xoá → SetNull) → theo goal cha gần nhất có PIC / người tạo.
//   - Goal con là goal riêng: xét PIC / người tạo của CHÍNH nó, KHÔNG thừa hưởng từ goal cha (chỉ khi nó không có ai).
//   - Key Result (không có cột người tạo): "của mình" khi mình là PIC của KR HOẶC goal chứa KR là của mình.
// Quyền RBAC (src/lib/rbac/catalog.ts): goals.edit_own / goals.edit ("của người khác") · goals.delete_own / goals.delete.
// Key "của người khác" là tập lớn hơn: có goals.edit thì sửa được MỌI goal, kể cả của mình. ADMIN: mọi cờ true.

/** Quyền RBAC goal hiệu lực của người gọi. */
export interface GoalGrants {
  /** goals.edit — sửa goal của người khác (kèm kiểm duyệt update của người khác). */
  editOthers: boolean;
  /** goals.edit_own — sửa goal của mình. */
  editOwn: boolean;
  /** goals.delete — xoá goal của người khác. */
  deleteOthers: boolean;
  /** goals.delete_own — xoá goal của mình. */
  deleteOwn: boolean;
}

/** Các cột quyết định goal "của ai". */
export interface GoalOwnership {
  id: string;
  parentId: string | null;
  ownerId: string | null;
  createdById: string | null;
}

/** Số tầng goal cha tối đa khi lần "của mình" lên trên (chặn dữ liệu lỗi có vòng lặp) — khớp MAX_TREE_DEPTH của cây goal. */
export const GOAL_OWNERSHIP_MAX_DEPTH = 12;

/** Goal có PIC hoặc người tạo không (không có ai → "của mình" theo goal cha). */
export function hasGoalOwner(goal: Pick<GoalOwnership, "ownerId" | "createdById">): boolean {
  return goal.ownerId != null || goal.createdById != null;
}

/**
 * Goal có phải "của mình" không. `parentOf(id)` trả goal cha (undefined = không có / không biết → không phải của mình).
 * Dừng ở goal đầu tiên có PIC / người tạo; quá GOAL_OWNERSHIP_MAX_DEPTH tầng hoặc gặp vòng lặp → không phải của mình.
 */
export function isOwnGoal(
  userId: string,
  goal: GoalOwnership,
  parentOf: (id: string) => GoalOwnership | undefined,
): boolean {
  const seen = new Set<string>();
  let current: GoalOwnership | undefined = goal;
  while (current && seen.size <= GOAL_OWNERSHIP_MAX_DEPTH && !seen.has(current.id)) {
    if (hasGoalOwner(current)) return current.ownerId === userId || current.createdById === userId;
    seen.add(current.id);
    current = current.parentId ? parentOf(current.parentId) : undefined;
  }
  return false;
}

/**
 * Sửa goal: tên, mô tả, ngày bắt đầu, PIC, goal cha, sản phẩm, phân loại; thêm / sửa / xoá KR; đăng update của goal;
 * meeting + action plan; file đính kèm.
 */
export function canEditGoal(grants: GoalGrants, own: boolean): boolean {
  return grants.editOthers || (grants.editOwn && own);
}

/** Xoá goal (cascade KR, update, ghi chú, meeting, file…). */
export function canDeleteGoal(grants: GoalGrants, own: boolean): boolean {
  return grants.deleteOthers || (grants.deleteOwn && own);
}

/**
 * Sửa KR (tên, mô tả, PIC, ngày bắt đầu, Target), đăng update KR, meeting review của KR: sửa được goal chứa KR,
 * HOẶC `goals.edit_own` khi mình là PIC của KR. Thêm / xoá KR = sửa goal (`goalEditable`), PIC của KR không xoá được KR.
 */
export function canEditKeyResult(
  grants: GoalGrants,
  userId: string,
  kr: { ownerId: string | null },
  goalEditable: boolean,
): boolean {
  return goalEditable || (grants.editOwn && kr.ownerId != null && kr.ownerId === userId);
}

/** Thêm Learning / Risk / Decision: sửa được goal, HOẶC `goals.edit_own` khi mình là PIC của ≥1 KR trong goal. */
export function canWriteGoalNotes(grants: GoalGrants, goalEditable: boolean, ownsKrInGoal: boolean): boolean {
  return goalEditable || (grants.editOwn && ownsKrInGoal);
}

/**
 * Sửa / xoá / đánh dấu xử lý 1 Learning / Risk / Decision: ai sửa được goal → mọi mục; người viết → mục CỦA MÌNH,
 * khi vẫn còn quyền thêm mục (`canWrite`).
 */
export function canModifyGoalNote(goalEditable: boolean, canWrite: boolean, isAuthor: boolean): boolean {
  return goalEditable || (canWrite && isAuthor);
}

/**
 * Sửa / xoá 1 update (lịch sử trạng thái): update của người khác chỉ `goals.edit` (kiểm duyệt); update CỦA MÌNH khi vẫn
 * còn quyền đăng update cho goal / KR đó (`canPost`) — PIC cũ đã bàn giao không đảo được lịch sử nữa.
 */
export function canModifyGoalUpdate(grants: Pick<GoalGrants, "editOthers">, canPost: boolean, isAuthor: boolean): boolean {
  return grants.editOthers || (canPost && isAuthor);
}

/** Cờ UI của 1 goal. */
export interface GoalUiAccess {
  canEdit: boolean;
  canDelete: boolean;
}

/** Tính canEdit / canDelete cho MỌI goal của cây trong 1 lần (không DB) — "của mình" lần lên cha ngay trong danh sách. */
export function goalAccessMap(userId: string, grants: GoalGrants, goals: readonly GoalOwnership[]): Map<string, GoalUiAccess> {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const parentOf = (id: string) => byId.get(id);
  return new Map(
    goals.map((g) => {
      const own = isOwnGoal(userId, g, parentOf);
      return [g.id, { canEdit: canEditGoal(grants, own), canDelete: canDeleteGoal(grants, own) }];
    }),
  );
}
