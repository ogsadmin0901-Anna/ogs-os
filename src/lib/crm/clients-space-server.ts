import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { canAccessSpace } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { CLIENTS_SPACE_WHERE, customerCreateSpace } from "@/lib/crm/clients-space-model";

// OGS-383 — máy chủ của luật "khách chỉ tạo trong space Clients" (luật thuần: clients-space-model.ts). Server-only, KHÔNG "use server".

/** Id space Clients (mã CLIENTS_SPACE_KEY + loại CRM); chưa có → null. Trùng mã khác hoa thường (hiếm) → space tạo sớm nhất. */
export async function findClientsSpaceId(): Promise<string | null> {
  const row = await db.space.findFirst({ where: CLIENTS_SPACE_WHERE, select: { id: true }, orderBy: { createdAt: "asc" } });
  return row?.id ?? null;
}

/** Space để tạo khách: không gửi → space Clients; space khác Clients / chưa có space Clients → ActionError (CLIENTS_SPACE_MSG). */
export async function resolveCustomerCreateSpaceId(requested: unknown): Promise<string> {
  const picked = customerCreateSpace(requested, await findClientsSpaceId());
  if ("error" in picked) throw new ActionError(picked.error);
  return picked.spaceId;
}

/**
 * Hiện nút Thêm khách hàng ở space `spaceId` không: phải là space Clients và người xem có quyền "Tạo khách hàng" ở đó (quyền có ở space khác,
 * vd Finance, không tính). Vai (CEO / Quản lý kinh doanh) do nơi gọi kiểm thêm như cũ.
 */
export async function canCreateCustomerIn(session: AuthSession, spaceId: string): Promise<boolean> {
  const clientsId = await findClientsSpaceId();
  return clientsId !== null && clientsId === spaceId && (await canAccessSpace(session, spaceId, "customer.create"));
}
