// OGS-383 — khách hàng chỉ được tạo trong space Clients (mã CLIENTS_SPACE_KEY, loại CRM). THUẦN — test: clients-space-model.test.ts.
// Máy chủ: clients-space-server.ts (tìm space Clients, kiểm space tạo khách) — createCustomer (src/actions/crm.ts) gọi cho MỌI đường tạo khách
// lẻ: form cũ, drawer Create Studio, màn Khách hàng, API POST /api/v1/clients, MCP create_customer. Nhập khách hàng loạt (Excel, Sale Funnel,
// nhập lần đầu) KHÔNG qua đây (PO chốt Q1 = B).
//  - Không gửi space → space Clients. Gửi space khác Clients (vd Finance — cũng loại CRM) → CLIENTS_SPACE_MSG.wrongSpace.
//  - Không có space Clients (bị đổi mã / chưa tạo) → CLIENTS_SPACE_MSG.noSpace, không cho chọn space khác; giao diện ẩn nút Thêm khách hàng.

import { CLIENTS_SPACE_KEY } from "@/lib/spaces/space-frame-model";

/** Câu lỗi (đã đăng ký ở src/i18n/server-error-sources.ts). */
export const CLIENTS_SPACE_MSG = {
  wrongSpace: "Khách hàng chỉ được tạo trong không gian Clients",
  noSpace: "Chưa có không gian Clients",
} as const;

const CRM_TYPE = "CRM";

/** Điều kiện Prisma tìm space Clients: mã CLIENTS_SPACE_KEY (không phân biệt hoa thường) + loại CRM — cùng luật với layout space. */
export const CLIENTS_SPACE_WHERE = { key: { equals: CLIENTS_SPACE_KEY, mode: "insensitive" }, type: CRM_TYPE } as const;

/** Space này có phải space Clients không (mã CLIENTS_SPACE_KEY + loại CRM). Space thiếu mã → không phải. */
export function isClientsSpace(space: { key?: string | null; type?: string | null } | null | undefined): boolean {
  if (!space) return false;
  return (space.key ?? "").trim().toUpperCase() === CLIENTS_SPACE_KEY && space.type === CRM_TYPE;
}

/**
 * Space để tạo khách: `requested` = space người gọi gửi (rỗng / không gửi → space Clients), `clientsSpaceId` = id space Clients (null = chưa
 * có). Trả { spaceId } hoặc { error } (câu CLIENTS_SPACE_MSG).
 */
export function customerCreateSpace(requested: unknown, clientsSpaceId: string | null): { spaceId: string } | { error: string } {
  if (!clientsSpaceId) return { error: CLIENTS_SPACE_MSG.noSpace };
  if (requested === undefined || requested === null || requested === "") return { spaceId: clientsSpaceId };
  return requested === clientsSpaceId ? { spaceId: clientsSpaceId } : { error: CLIENTS_SPACE_MSG.wrongSpace };
}
