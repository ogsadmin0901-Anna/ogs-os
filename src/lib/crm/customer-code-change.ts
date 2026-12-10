import { ActionError } from "@/lib/action-error";
import {
  CUSTOMER_CODE_FIELD,
  CUSTOMER_CODE_NOT_FOUND,
  CUSTOMER_CODE_SAME,
  customerCodeFormatError,
  customerCodeTakenMessage,
  normalizeCustomerCodeInput,
} from "@/lib/crm/customer-code-model";

// Lõi đổi Mã KH (OGS-93) — chạy TRONG 1 transaction (store bọc tx): kiểm hết rồi mới ghi; lỗi bất kỳ → transaction huỷ,
// không ghi gì. Liên kết deal / dự án / việc / hoạt động nối theo id khách nên không đổi gì ở các bảng đó.
// Quyền Admin hệ thống kiểm ở action (src/actions/crm.ts changeCustomerCode) TRƯỚC khi gọi hàm này.

export interface CustomerCodeRow {
  id: string;
  spaceId: string;
  name: string;
  code: string | null;
}

export interface CustomerCodeStore {
  findCustomer(id: string): Promise<CustomerCodeRow | null>;
  /** Khách KHÁC `exceptId` trong space đang giữ mã `code` (không phân biệt hoa thường). */
  findCodeHolder(spaceId: string, code: string, exceptId: string): Promise<{ id: string; name: string } | null>;
  updateCode(id: string, code: string): Promise<void>;
  /** Bộ đếm CUS của space = GREATEST(bộ đếm hiện tại, số CUS lớn nhất đang có) — gọi SAU khi cập nhật mã. */
  raiseCustomerCounter(spaceId: string): Promise<void>;
  logChange(entry: { customerId: string; field: string; oldValue: string | null; newValue: string; userId: string }): Promise<void>;
}

export interface CustomerCodeChange {
  customerId: string;
  spaceId: string;
  oldCode: string | null;
  newCode: string;
}

export async function changeCustomerCodeWith(
  store: CustomerCodeStore,
  input: { customerId: string; newCode: unknown; userId: string },
): Promise<CustomerCodeChange> {
  const newCode = normalizeCustomerCodeInput(input.newCode);
  const formatError = customerCodeFormatError(newCode);
  if (formatError) throw new ActionError(formatError);
  const customer = await store.findCustomer(input.customerId);
  if (!customer) throw new ActionError(CUSTOMER_CODE_NOT_FOUND);
  if (customer.code === newCode) throw new ActionError(CUSTOMER_CODE_SAME);
  const holder = await store.findCodeHolder(customer.spaceId, newCode, customer.id);
  if (holder) throw new ActionError(customerCodeTakenMessage(newCode, holder.name));

  const { id, spaceId, code: oldCode } = customer;
  await store.updateCode(id, newCode);
  await store.raiseCustomerCounter(spaceId);
  await store.logChange({ customerId: id, field: CUSTOMER_CODE_FIELD, oldValue: oldCode, newValue: newCode, userId: input.userId });
  return { customerId: id, spaceId, oldCode, newCode };
}
