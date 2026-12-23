import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { loadCustomerAccess } from "@/lib/crm/customer-access";
import { commerceViewerOf } from "@/lib/commerce/commerce-access";
import { canViewAnnexes } from "@/lib/annexes/annex-server";
import { visibleBrandTabs, type BrandTabEntry } from "@/lib/crm/brand-page-model";

// Trang Nhãn hàng (OGS-216) — nạp khách + Nhãn + quyền tab ở máy chủ. Server-only, KHÔNG "use server".
// Xem được Nhãn = xem được khách (thành viên space CRM của khách + phạm vi khách OGS-174 — loadCustomerAccess) VÀ Nhãn thuộc đúng khách,
// khách thuộc đúng space trên URL. Sai bất kỳ điều nào → null (trang trả 404, không lộ bản ghi nào có thật).

export interface BrandPageData {
  customer: { id: string; name: string; code: string | null; spaceId: string };
  brand: { id: string; name: string; archived: boolean };
  tabs: BrandTabEntry[];
}

export async function loadBrandPage(session: AuthSession, spaceId: string, customerId: string, brandId: string): Promise<BrandPageData | null> {
  if (!isId(spaceId) || !isId(customerId) || !isId(brandId)) return null;
  let access: Awaited<ReturnType<typeof loadCustomerAccess>>;
  try {
    access = await loadCustomerAccess(session, customerId);
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  }
  if (access.customer.spaceId !== spaceId) return null;
  const [customer, brand, commerce, annexView] = await Promise.all([
    db.crmCustomer.findUnique({ where: { id: access.customer.id }, select: { id: true, name: true, code: true, spaceId: true } }),
    db.customerBrand.findFirst({ where: { id: brandId, customerId: access.customer.id }, select: { id: true, name: true, archivedAt: true } }),
    commerceViewerOf(session.user.id).catch(() => null),
    canViewAnnexes(session),
  ]);
  if (!customer || !brand) return null;
  const tabs = visibleBrandTabs({ scope: session.user.workScope, commerceView: commerce?.canView ?? false, annexView });
  return { customer, brand: { id: brand.id, name: brand.name, archived: !!brand.archivedAt }, tabs };
}
