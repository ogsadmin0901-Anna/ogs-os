// Tab "Client Overview" của CEO Overview (OGS-190, V6.3 CEO · 02) — luật THUẦN (không db), test: ceo-clients-model.test.ts.
// Tách khối Khách hàng của OGS-135 ra tab riêng, đếm theo 5 trạng thái khách của OGS-169 (cột crm_customer.status — client-status-model.ts):
//  - Bảng Trạng thái · Số khách · Doanh thu + dòng Tổng cộng; biểu đồ Tỷ trọng: mỗi trạng thái 2 thanh (% số khách, % doanh thu trên tổng).
//  - Khách có trạng thái ngoài 5 giá trị → dòng "Chưa có trạng thái" (chỉ hiện khi n > 0) → tổng các dòng luôn = tổng khách.
//  - Doanh thu: hóa đơn loại Doanh thu (countsAsRevenue), trước VAT, ngày xuất từ 01/01 năm hiện tại đến hôm nay, gắn được khách qua
//    hóa đơn → hợp đồng → dự án → khách. Không gắn được khách (hoặc khách ngoài phạm vi xem) → không tính. Tổng cộng = tổng các dòng.
//  - Link: bấm 1 trạng thái → danh sách Khách hàng của space CRM tạo sớm nhất, lọc ô Trạng thái (?st= — cách link của OGS-135). Ô lọc của
//    danh sách còn dùng danh mục "Trạng thái hồ sơ" cũ → tick mọi mục cũ ánh xạ sang trạng thái đó (statusFromLegacyName — gồm cả "Chưa có"
//    cho Đang chào dịch vụ, vì hồ sơ chưa có trạng thái cũ được coi là PITCHING).

import type { Ymd } from "@/lib/calendar-time";
import { CLIENT_STATUSES, isClientStatus, statusFromLegacyName, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { NONE_FILTER } from "@/lib/crm/customer-list-filter";
import { customerListCodec } from "@/lib/crm/customer-list-query";
import { countsAsRevenue } from "@/lib/finance/finance-catalog";

export const NO_CLIENT_STATUS = "none" as const;
export type ClientRowKey = ClientStatusValue | typeof NO_CLIENT_STATUS;

export interface ClientFact {
  id: string;
  spaceId: string;
  /** crm_customer.status. */
  status: string;
}

export interface RevenueInvoiceFact {
  id: string;
  amountExVat: number;
  issueYmd: Ymd | null;
  revenueType: string;
  /** Dự án của hợp đồng; null = hợp đồng chưa gắn dự án. */
  projectId: string | null;
}

/** 1 mục danh mục "Trạng thái hồ sơ" cũ của 1 space CRM. */
export interface LegacyStatusItem {
  id: string;
  spaceId: string;
  name: string;
}

export interface CrmSpaceFact {
  id: string;
  /** ms — space tạo sớm nhất đứng đầu. */
  createdAt: number;
}

export interface ClientStatusRow {
  key: ClientRowKey;
  count: number;
  /** null = người xem không có finance.view. */
  revenue: number | null;
  /** % số khách trên tổng (0–1); tổng 0 → null. */
  countRatio: number | null;
  /** % doanh thu trên tổng (0–1); tổng doanh thu 0 hoặc không có quyền → null. */
  revenueRatio: number | null;
  /** Link danh sách khách đã lọc; null = không mở được. */
  href: string | null;
}

export interface ClientOverview {
  rows: ClientStatusRow[];
  total: { count: number; revenue: number | null };
  /** Kỳ doanh thu. */
  period: { from: Ymd; to: Ymd };
}

/** Kỳ doanh thu: 01/01 năm của `today` → `today` (Anna chốt 21/12). */
export const revenuePeriod = (today: Ymd): { from: Ymd; to: Ymd } => ({ from: `${today.slice(0, 4)}-01-01`, to: today });

const ratio = (n: number, total: number): number | null => (total > 0 ? n / total : null);

/** Space tạo sớm nhất (bằng giờ → theo id). */
export function firstSpaceId(spaces: readonly CrmSpaceFact[]): string | null {
  return [...spaces].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]?.id ?? null;
}

/** Link danh sách Khách hàng của space lọc theo trạng thái mới (qua các mục cũ ánh xạ sang nó). Không có mục nào → null. */
export function clientStatusHref(status: ClientStatusValue, spaceId: string, catalog: readonly LegacyStatusItem[]): string | null {
  const ids = catalog.filter((c) => c.spaceId === spaceId && statusFromLegacyName(c.name) === status).map((c) => c.id);
  if (statusFromLegacyName(null) === status) ids.push(NONE_FILTER);
  if (ids.length === 0) return null;
  const codec = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set() });
  const params = codec.write({ ...codec.parse(new URLSearchParams()), status: ids });
  return `/spaces/${encodeURIComponent(spaceId)}/customers?${params.toString().replace(/%2C/gi, ",")}`;
}

/**
 * HÀM CHUNG của tab: đếm khách theo 5 trạng thái (+ "Chưa có trạng thái" khi n > 0), cộng doanh thu theo khách. `projectCustomer` = dự án →
 * khách (server chọn 1 khách / dự án). `canViewMoney` = false → không có số tiền nào trong kết quả.
 */
export function buildClientOverview(input: {
  customers: readonly ClientFact[];
  invoices: readonly RevenueInvoiceFact[];
  projectCustomer: ReadonlyMap<string, string>;
  catalog: readonly LegacyStatusItem[];
  spaces: readonly CrmSpaceFact[];
  today: Ymd;
  canViewMoney: boolean;
}): ClientOverview {
  const period = revenuePeriod(input.today);
  const statusOf = new Map<string, ClientRowKey>();
  for (const c of input.customers) if (!statusOf.has(c.id)) statusOf.set(c.id, isClientStatus(c.status) ? c.status : NO_CLIENT_STATUS);

  const counts = new Map<ClientRowKey, number>();
  for (const key of statusOf.values()) counts.set(key, (counts.get(key) ?? 0) + 1);

  const revenue = new Map<ClientRowKey, number>();
  if (input.canViewMoney) {
    for (const inv of input.invoices) {
      if (!countsAsRevenue(inv.revenueType) || !inv.issueYmd || inv.issueYmd < period.from || inv.issueYmd > period.to || !inv.projectId) continue;
      const customerId = input.projectCustomer.get(inv.projectId);
      const key = customerId ? statusOf.get(customerId) : undefined;
      if (key) revenue.set(key, (revenue.get(key) ?? 0) + inv.amountExVat);
    }
  }

  const totalCount = statusOf.size;
  const totalRevenue = input.canViewMoney ? [...revenue.values()].reduce((s, v) => s + v, 0) : null;
  const space = firstSpaceId(input.spaces);
  const keys: ClientRowKey[] = [...CLIENT_STATUSES, ...((counts.get(NO_CLIENT_STATUS) ?? 0) > 0 ? [NO_CLIENT_STATUS] : [])];
  const rows = keys.map((key): ClientStatusRow => {
    const count = counts.get(key) ?? 0;
    const rev = input.canViewMoney ? (revenue.get(key) ?? 0) : null;
    return {
      key,
      count,
      revenue: rev,
      countRatio: ratio(count, totalCount),
      revenueRatio: rev === null || totalRevenue === null ? null : ratio(rev, totalRevenue),
      href: space && key !== NO_CLIENT_STATUS ? clientStatusHref(key, space, input.catalog) : null,
    };
  });
  return { rows, total: { count: totalCount, revenue: totalRevenue }, period };
}

/**
 * Dự án → 1 khách: bảng nối Khách ↔ Dự án (OGS-61, gắn sớm nhất trước); dự án chưa gắn mà cấp từ phụ lục V6.3 → khách của phụ lục.
 * Dự án gắn nhiều khách chỉ tính cho khách gắn đầu tiên (không cộng 1 hóa đơn 2 lần).
 */
export function mapProjectCustomers(
  links: readonly { projectId: string; customerId: string; createdAt: number }[],
  annexClients: readonly { projectId: string; customerId: string }[],
): Map<string, string> {
  const out = new Map<string, string>();
  const sorted = [...links].sort((a, b) => a.createdAt - b.createdAt || a.customerId.localeCompare(b.customerId));
  for (const l of sorted) if (!out.has(l.projectId)) out.set(l.projectId, l.customerId);
  for (const a of annexClients) if (!out.has(a.projectId)) out.set(a.projectId, a.customerId);
  return out;
}
