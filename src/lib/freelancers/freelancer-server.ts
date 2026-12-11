import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import {
  FREELANCER_ARCHIVED,
  FREELANCER_NOT_FOUND,
  FREELANCERS_PER_ITEM_MAX,
  rejectedFreelancerIds,
  toFreelancerView,
  uniqueIds,
  type FreelancerView,
} from "@/lib/freelancers/freelancer-model";

// Freelancer trên việc (OGS-145) — server-only, KHÔNG "use server". Người gọi (tạo / sửa việc) đã kiểm quyền sửa việc.

export const FREELANCER_VIEW_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  note: true,
  archivedAt: true,
  createdById: true,
} as const;

/**
 * Kiểm danh sách freelancer gửi lên khi lưu việc: id phải có trong danh bạ; freelancer đã ẩn chỉ giữ được nếu đã có trên việc (`current`).
 * undefined = không đổi (không gửi) → trả undefined (không ghi đè — vd lưu qua mobile / API agent).
 */
export async function assertFreelancerIds(next: readonly string[] | undefined, current: readonly string[] = []): Promise<string[] | undefined> {
  if (next === undefined) return undefined;
  const ids = uniqueIds(next);
  if (ids.length === 0) return [];
  if (ids.length > FREELANCERS_PER_ITEM_MAX) throw new ActionError(FREELANCER_NOT_FOUND);
  const rows = await db.freelancer.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } });
  if (rows.length !== ids.length) throw new ActionError(FREELANCER_NOT_FOUND);
  const active = new Set(rows.filter((r) => r.archivedAt === null).map((r) => r.id));
  if (rejectedFreelancerIds(ids, current, active).length > 0) throw new ActionError(FREELANCER_ARCHIVED);
  return ids;
}

/** Freelancer của 1 việc (giữ thứ tự gán) — hiện tên kể cả đã ẩn. */
export async function freelancerViewsOf(ids: readonly string[], viewer: { userId: string; isAdmin: boolean }): Promise<FreelancerView[]> {
  if (ids.length === 0) return [];
  const rows = await db.freelancer.findMany({ where: { id: { in: [...ids] } }, select: FREELANCER_VIEW_SELECT });
  const byId = new Map(rows.map((r) => [r.id, toFreelancerView(r, viewer)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
