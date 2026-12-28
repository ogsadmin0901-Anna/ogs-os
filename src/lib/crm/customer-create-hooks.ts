import type { Prisma } from "@prisma/client";

// OGS-367 — việc thêm chạy trong CÙNG transaction tạo khách của createCustomer (src/actions/crm.ts). Chỉ nơi gọi trên máy chủ truyền được
// (form Tạo khách của Create Studio: khoá chống trùng, nhãn đầu tiên, đầu mối). Trình duyệt / API / MCP không gửi được hàm → createCustomer
// chạy như cũ. Lỗi ném trong hàm → cả transaction quay lui (không còn khách tạo dở).

export interface CreatedCustomerRef {
  id: string;
  ownerId: string | null;
  industryId: string | null;
}

export interface CreateCustomerHooks {
  /** Chạy đầu transaction, trước khi khoá / kiểm trùng tên (vd giữ khoá chống trùng — trùng khoá thì lỗi P2002, không tạo gì). */
  beforeInsert?: (tx: Prisma.TransactionClient) => Promise<void>;
  /** Chạy ngay sau khi tạo dòng khách (vd tạo nhãn đầu tiên, đầu mối, gắn khoá chống trùng với khách). */
  afterInsert?: (tx: Prisma.TransactionClient, created: CreatedCustomerRef) => Promise<void>;
}
