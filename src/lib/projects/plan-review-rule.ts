// Luật ai duyệt plan dự án (thuần, test được): PIC dự án hoặc admin hệ thống; bot không bao giờ (kể cả bot là PIC / ADMIN).
export function canReviewProjectPlan(a: { userId: string; isSystemAdmin: boolean; isBot: boolean; ownerId: string | null }): boolean {
  if (a.isBot) return false;
  if (a.ownerId !== null && a.ownerId === a.userId) return true;
  return a.isSystemAdmin;
}

/**
 * Đổi người phụ trách (PIC): dự án chưa có plan và chưa giao Agent lên plan → ai sửa được dự án cũng đổi được; đã có plan / Agent
 * lên plan → chỉ người duyệt hiện tại (PIC hiện tại hoặc admin, người thật). Chặn editor tự đặt mình làm PIC để tự duyệt plan.
 */
export function canChangeProjectOwner(a: {
  userId: string;
  isSystemAdmin: boolean;
  isBot: boolean;
  ownerId: string | null;
  planStatus: string | null;
  plannerId: string | null;
}): boolean {
  if (a.planStatus === null && a.plannerId === null) return true;
  return canReviewProjectPlan(a);
}

/**
 * Đổi / gỡ Agent lên plan ĐÃ có: chỉ người duyệt hiện tại (PIC / admin, người thật). Giao Agent khi chưa có thì theo luật cũ.
 * Không có bước này thì editor gỡ planner trước rồi mới đổi PIC (vòng qua canChangeProjectOwner).
 */
export function canChangeProjectPlanner(a: {
  userId: string;
  isSystemAdmin: boolean;
  isBot: boolean;
  ownerId: string | null;
  plannerId: string | null;
  nextPlannerId: string | null | undefined;
}): boolean {
  if (a.plannerId === null || a.nextPlannerId === undefined || a.nextPlannerId === a.plannerId) return true;
  return canReviewProjectPlan(a);
}
