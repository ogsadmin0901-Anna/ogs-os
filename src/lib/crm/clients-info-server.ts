import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { loadClientsOverview } from "@/lib/crm/clients-screen-server";
import { brandRunState, type ClientInfo, type ClientInfoContact } from "@/lib/crm/clients-info-model";
import type { ClientRow } from "@/lib/crm/clients-screen-model";

// OGS-247 — dữ liệu tab "Thông tin & Đầu mối" (Mockup Phần 3) cho 1 khách. Server-only, KHÔNG "use server".
//  - Khách phải nằm trong `rows` (danh sách khách người xem thấy — loadClientRows: thành viên space + phạm vi vai). Ngoài phạm vi → null (màn
//    "Không có quyền", không lộ gì).
//  - Nhãn: bảng Nhãn hàng của Tổng quan (cùng luật gán dự án ↔ nhãn) + PIC nhãn; trạng thái nhãn tự tính (G4). Không có tiền ở tab này.
//  - Mã số thuế / Địa chỉ: chỉ khi có quyền "customer.billing.view" (không có → không đọc 2 cột).

const CONTACT_ROLES = new Set(["DECISION", "OPERATION", "ACCOUNTING"]);

export async function loadClientInfo(session: AuthSession, spaceId: string, rows: readonly ClientRow[], customerId: string): Promise<ClientInfo | null> {
  const row = rows.find((r) => r.id === customerId);
  if (!row) return null;
  const policy = await loadCustomerPolicy(session, spaceId);
  const billingVisible = policy?.has("customer.billing.view") ?? false;
  const [customer, overview, brandMeta, contacts] = await Promise.all([
    db.crmCustomer.findUnique({
      where: { id: row.id },
      select: {
        legalEntity: true,
        billingEmail: true,
        paymentTerm: true,
        // Không có quyền → không đọc 2 cột hoá đơn (không lọt ra dữ liệu trang).
        ...(billingVisible ? { taxCode: true, billingAddress: true } : {}),
        owner: { select: { id: true, name: true } },
      },
    }),
    loadClientsOverview(session, [row], row.id, false),
    db.customerBrand.findMany({ where: { customerId: row.id, archivedAt: null }, select: { id: true, pic: { select: { name: true } } } }),
    db.crmCustomerContact.findMany({
      where: { customerId: row.id, isActive: true },
      select: { id: true, fullName: true, title: true, phone: true, email: true, channel: true, role: true, isPrimary: true, createdAt: true },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      take: 200,
    }),
  ]);
  if (!customer || overview.kind !== "ok") return null;
  const billing = customer as typeof customer & { taxCode?: string | null; billingAddress?: string | null };
  const statusOf = new Map(overview.overview.projects.map((p) => [p.id, p.contractStatus]));
  const picOf = new Map(brandMeta.map((b) => [b.id, b.pic?.name ?? null]));
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    legalEntity: customer.legalEntity,
    taxCode: billingVisible ? (billing.taxCode ?? null) : null,
    address: billingVisible ? (billing.billingAddress ?? null) : null,
    billingVisible,
    billingEmail: customer.billingEmail,
    paymentTerm: customer.paymentTerm,
    pic: customer.owner,
    brands: overview.overview.brands.map((b) => ({
      id: b.id,
      name: b.name,
      industry: b.industry,
      channels: b.channels,
      picName: picOf.get(b.id) ?? null,
      projectCount: b.projects.length + b.hiddenProjectCount,
      state: brandRunState(b.projects.map((p) => statusOf.get(p.id) ?? null)),
    })),
    contacts: contacts.map(
      (c): ClientInfoContact => ({
        id: c.id,
        fullName: c.fullName,
        title: c.title,
        phone: c.phone,
        email: c.email,
        zalo: c.channel === "ZALO",
        role: c.role && CONTACT_ROLES.has(c.role) ? (c.role as ClientInfoContact["role"]) : null,
        isPrimary: c.isPrimary,
      }),
    ),
  };
}
