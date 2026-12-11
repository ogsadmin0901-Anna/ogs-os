"use server";

import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { isId } from "@/lib/ids";
import {
  FREELANCER_MANAGE_DENIED,
  FREELANCER_NAME_REQUIRED,
  FREELANCER_NOT_FOUND,
  canManageFreelancer,
  freelancerInputSchema,
  toFreelancerView,
  type FreelancerData,
  type FreelancerView,
} from "@/lib/freelancers/freelancer-model";
import { FREELANCER_VIEW_SELECT } from "@/lib/freelancers/freelancer-server";

// Danh bạ Freelancer bên ngoài (OGS-145) — dùng chung toàn công ty, freelancer không có tài khoản.
//  - Xem / thêm: người đăng nhập (ô Người phối hợp của việc — quyền gán vào việc kiểm khi lưu việc: quyền sửa việc đó).
//  - Sửa / ẩn / hiện lại: người tạo freelancer hoặc Admin (kiểm ở đây, không chỉ ẩn nút).
//  - Không mở cho API agent / MCP (OS_BLOCKED_MODULES — src/lib/agent/os-actions-model.ts).

const viewerOf = (session: AuthSession) => ({ userId: session.user.id, isAdmin: isSystemAdmin(session) });

/** Dữ liệu form → đã kiểm (cắt khoảng trắng, rỗng → null). Lỗi → câu tiếng Việt của luật (không kèm tiền tố "Dữ liệu không hợp lệ"). */
function parseFreelancer(input: unknown): FreelancerData {
  const result = freelancerInputSchema.safeParse(input);
  if (!result.success) throw new ActionError(result.error.issues[0]?.message ?? FREELANCER_NAME_REQUIRED);
  return result.data;
}

async function manageable(session: AuthSession, id: unknown) {
  if (typeof id !== "string" || !isId(id)) throw new ActionError(FREELANCER_NOT_FOUND);
  const row = await db.freelancer.findUnique({ where: { id }, select: FREELANCER_VIEW_SELECT });
  if (!row) throw new ActionError(FREELANCER_NOT_FOUND);
  if (!canManageFreelancer(viewerOf(session), row)) throw new ActionError(FREELANCER_MANAGE_DENIED);
  return row;
}

/** Cả danh bạ (kể cả đã ẩn — để việc cũ hiện tên); ô chọn chỉ mời chọn freelancer đang dùng. Xếp theo tên. */
export async function listFreelancers(): Promise<FreelancerView[]> {
  const session = await requireAuth();
  const rows = await db.freelancer.findMany({ select: FREELANCER_VIEW_SELECT, orderBy: [{ name: "asc" }, { id: "asc" }], take: 2000 });
  const viewer = viewerOf(session);
  return rows.map((r) => toFreelancerView(r, viewer));
}

/** Thêm nhanh vào danh bạ (từ ô Người phối hợp) — trả freelancer vừa thêm để ô chọn chọn luôn. */
export async function createFreelancer(input: unknown): Promise<FreelancerView> {
  const session = await requireAuth();
  const data = parseFreelancer(input);
  const row = await db.freelancer.create({ data: { ...data, createdById: session.user.id }, select: FREELANCER_VIEW_SELECT });
  return toFreelancerView(row, viewerOf(session));
}

/** Sửa Tên / SĐT / Email / Ghi chú — người tạo hoặc Admin. */
export async function updateFreelancer(id: string, input: unknown): Promise<FreelancerView> {
  const session = await requireAuth();
  const current = await manageable(session, id);
  const data = parseFreelancer(input);
  const row = await db.freelancer.update({ where: { id: current.id }, data, select: FREELANCER_VIEW_SELECT });
  return toFreelancerView(row, viewerOf(session));
}

/** Ẩn (archived = true) / dùng lại — người tạo hoặc Admin. Ẩn không gỡ freelancer khỏi việc cũ. */
export async function setFreelancerArchived(id: string, archived: boolean): Promise<FreelancerView> {
  const session = await requireAuth();
  const current = await manageable(session, id);
  if (typeof archived !== "boolean") throw new ActionError(FREELANCER_NOT_FOUND);
  const row = await db.freelancer.update({
    where: { id: current.id },
    data: { archivedAt: archived ? (current.archivedAt ?? new Date()) : null },
    select: FREELANCER_VIEW_SELECT,
  });
  return toFreelancerView(row, viewerOf(session));
}
