"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/require-auth";
import { assertId } from "@/lib/ids";
import { assertCustomerCan, loadCustomerAccess } from "@/lib/crm/customer-access";
import {
  addCustomerBrand,
  listCustomerBrands,
  renameCustomerBrand,
  setCustomerBrandArchived,
} from "@/lib/tasks/customer-brand-server";
import { deleteBrandAsCeo, type BrandDeleteResult } from "@/lib/crm/client-delete-server";

// Mục "Nhãn" ở hồ sơ khách (OGS-171): xem = xem được khách; thêm / đổi tên / ẩn = sửa được khách ("customer.edit", hoặc
// "customer.edit_own" khi mình phụ trách) — kiểm ở đây, không chỉ ẩn nút. Nhãn ẩn không còn trong ô Nhãn của form Tạo việc,
// việc cũ vẫn giữ nhãn.
// OGS-322: Xoá nhãn — CHỈ CEO V6.3 (Admin, người phụ trách, bot / MCP → "Chỉ CEO V6.3 xoá được…"); nhãn có dữ liệu liên quan (việc, dự án, báo
// giá, phụ lục, kế hoạch ngân sách, NMV, brief…) → không xoá, trả số lượng + gợi ý Ẩn nhãn. Luật: src/lib/crm/client-delete-server.ts.

export interface CustomerBrandView {
  id: string;
  name: string;
  archived: boolean;
}

const view = (rows: { id: string; name: string; archivedAt: Date | null }[]): CustomerBrandView[] =>
  rows.map((r) => ({ id: r.id, name: r.name, archived: !!r.archivedAt }));

async function editAccess(customerId: unknown) {
  const session = await requireAuth();
  const access = await loadCustomerAccess(session, customerId);
  assertCustomerCan(access, "edit");
  return { userId: session.user.id, customerId: access.customer.id, spaceId: access.customer.spaceId };
}

function refresh(spaceId: string, customerId: string) {
  revalidatePath(`/spaces/${spaceId}/customers/${customerId}`);
}

export async function getCustomerBrands(customerId: string): Promise<{ brands: CustomerBrandView[]; canEdit: boolean }> {
  const session = await requireAuth();
  const access = await loadCustomerAccess(session, customerId);
  return { brands: view(await listCustomerBrands(access.customer.id)), canEdit: access.can.edit };
}

export async function addBrandToCustomer(customerId: string, name: string): Promise<CustomerBrandView[]> {
  const { userId, customerId: id, spaceId } = await editAccess(customerId);
  await addCustomerBrand(userId, id, name, { reuse: false });
  refresh(spaceId, id);
  return view(await listCustomerBrands(id));
}

export async function renameBrandOfCustomer(customerId: string, brandId: string, name: string): Promise<CustomerBrandView[]> {
  const { customerId: id, spaceId } = await editAccess(customerId);
  await renameCustomerBrand(id, assertId(brandId, "Nhãn"), name);
  refresh(spaceId, id);
  return view(await listCustomerBrands(id));
}

export async function setBrandHidden(customerId: string, brandId: string, hidden: boolean): Promise<CustomerBrandView[]> {
  const { customerId: id, spaceId } = await editAccess(customerId);
  await setCustomerBrandArchived(id, assertId(brandId, "Nhãn"), hidden === true);
  refresh(spaceId, id);
  return view(await listCustomerBrands(id));
}

export type DeleteCustomerBrandResult = BrandDeleteResult;

/** Xoá nhãn (CEO V6.3 — OGS-322). Có dữ liệu liên quan → `status: "blocked"` + số lượng từng loại, nhãn giữ nguyên. */
export async function deleteCustomerBrand(brandId: string): Promise<DeleteCustomerBrandResult> {
  const session = await requireAuth();
  const { spaceId, ...result } = await deleteBrandAsCeo(session, brandId);
  if (result.status === "deleted") revalidatePath(`/spaces/${spaceId}`, "layout");
  return result;
}
