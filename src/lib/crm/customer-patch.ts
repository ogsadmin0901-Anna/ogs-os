// Luật dữ liệu khách hàng client được ghi (zod whitelist) — THUẦN, dùng chung cho src/actions/crm.ts (tạo / sửa 1 khách)
// và Sheet khách hàng lưu theo lô (src/actions/crm-customer-sheet.ts, EXC-2027) để 2 đường giữ cùng luật.
import { z } from "zod";
import { PRODUCT_LINES_PER_CUSTOMER_MAX } from "@/lib/crm/customer-group-model";

// Trường khách hàng client được ghi (chặn spaceId / id / quan hệ lồng…); mỗi thay đổi ghi CustomerChangeLog.
// leadSourceId: Nguồn lead gốc — docs/specs/CRM-lead-dashboard.md 6.4.
// KHÔNG có "code": mã khách do hệ thống cấp (CUS###) — chỉ Admin hệ thống đổi được qua changeCustomerCode (OGS-93).
// OGS-93: bỏ "legacyCode" (Mã cũ) — cột DB còn giữ dữ liệu cũ nhưng không ai ghi nữa (client gửi lên thì zod bỏ qua).
export const CUSTOMER_FIELDS = ["name", "email", "phone", "company", "address", "notes", "tags", "ownerId", "leadSourceId"] as const;
export type CustomerField = (typeof CUSTOMER_FIELDS)[number];
export type CustomerPatch = { name?: string } & { [K in Exclude<CustomerField, "name">]?: string | null };

/** Chuỗi tuỳ chọn: "" / null → null (xoá giá trị), không gửi → không đổi. */
const optionalText = (max: number, label: string) =>
  z
    .string({ error: `${label} không hợp lệ` })
    .max(max, `${label} tối đa ${max} ký tự`)
    .nullish()
    .transform((v) => (v === "" ? null : v));
const customerName = z
  .string({ error: "Tên khách hàng không hợp lệ" })
  .trim()
  .min(1, "Tên khách hàng không được để trống")
  .max(200, "Tên khách hàng tối đa 200 ký tự");
export const customerPatchSchema = z.object(
  {
    name: customerName.optional(),
    email: optionalText(200, "Email"),
    phone: optionalText(50, "Số điện thoại"),
    company: optionalText(200, "Công ty"),
    address: optionalText(2000, "Địa chỉ"),
    notes: optionalText(10_000, "Ghi chú"),
    tags: optionalText(500, "Tag"),
    ownerId: optionalText(40, "Người phụ trách"),
    leadSourceId: optionalText(40, "Nguồn lead"),
  },
  { error: "Dữ liệu khách hàng không hợp lệ" },
);
export const customerCreateSchema = customerPatchSchema.extend({ name: customerName });

/**
 * Nhóm khách + Product line đã dùng (EXC-2176) — ghi riêng ngoài CUSTOMER_FIELDS (Sheet / nhập Excel chưa có 2 cột này, spec mục 2).
 * Không gửi → không đổi; customerGroupId "" / null → "Chưa có nhóm"; productLineIds = toàn bộ danh sách mới (rỗng = bỏ hết).
 * OGS-57: Ngành + Trạng thái hồ sơ (danh mục) — cũng ghi riêng để lịch sử lưu TÊN lúc đổi (như Nhóm khách).
 */
export const customerExtrasSchema = z.object(
  {
    customerGroupId: optionalText(40, "Nhóm khách"),
    industryId: optionalText(40, "Ngành"),
    profileStatusId: optionalText(40, "Trạng thái hồ sơ"),
    productLineIds: z
      .array(z.string({ error: "Product line không hợp lệ" }).min(1).max(40), { error: "Product line không hợp lệ" })
      .max(PRODUCT_LINES_PER_CUSTOMER_MAX, `Chọn tối đa ${PRODUCT_LINES_PER_CUSTOMER_MAX} Product line`)
      .optional(),
    /**
     * OGS-169: trạng thái khách 5 giá trị (API) + lý do hủy (bắt buộc khi vào Đã hủy) — kiểm ở setCustomerStatus (customer-status-db.ts).
     * Giá trị lạ để setCustomerStatus báo câu lỗi riêng.
     */
    status: z.unknown().optional(),
    cancelReason: z.string({ error: "Lý do hủy không hợp lệ" }).max(10_000, "Lý do hủy tối đa 500 ký tự").nullish(),
    /** OGS-169: nhóm phụ trách khách (chỉ CEO / Admin đổi — canSetCustomerTeam). "" / null = bỏ nhóm. */
    teamId: optionalText(40, "Nhóm phụ trách"),
  },
  { error: "Dữ liệu khách hàng không hợp lệ" },
);

/** Bỏ trường không gửi (undefined) — chỉ ghi / log những trường client thực sự đổi. */
export function toCustomerPatch(parsed: z.infer<typeof customerPatchSchema>): CustomerPatch {
  return Object.fromEntries(CUSTOMER_FIELDS.filter((key) => parsed[key] !== undefined).map((key) => [key, parsed[key]])) as CustomerPatch;
}

/** Giá trị ghi CustomerChangeLog (VarChar 1000): trống → null. */
export const asLogValue = (v: unknown) => (v == null || v === "" ? null : String(v).slice(0, 1000));
