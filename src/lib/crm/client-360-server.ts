import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { vnToday } from "@/lib/calendar-time";
import { readableProjectIds } from "@/lib/projects/project-access";
import { loadClientsOverview } from "@/lib/crm/clients-screen-server";
import { loadClientsWorkTree } from "@/lib/crm/clients-work-tree-server";
import { loadCustomerWorkingLinks } from "@/lib/crm/customer-working-link-server";
import { clientFinance } from "@/lib/crm/clients-overview-model";
import { loadCustomerInvoiceMoney } from "@/lib/crm/customer-money";
import { EMPTY_CUSTOMER_INVOICE_MONEY } from "@/lib/crm/customer-invoice-money-model";
import { isStatusCeo } from "@/lib/crm/client-status-model";
import { loadIsLegacyClient } from "@/lib/crm/customer-status-db";
import type { ClientRow, ClientsViewer } from "@/lib/crm/clients-screen-model";
import {
  brandNamesFact,
  client360Brands,
  focusTasks,
  isSignedMainContract,
  workProgress,
  workingLinkSummary,
  type Client360Data,
} from "@/lib/crm/client-360-model";

// OGS-358 — dữ liệu tab Client 360 cho 1 khách. Server-only, KHÔNG "use server". Luật tính: client-360-model.ts.
//  - Khách phải nằm trong `rows` (khách người xem thấy — loadClientRows). Ngoài phạm vi → null (màn "Không có quyền").
//  - Tiền: chỉ khi viewer.canSeeClientFinance (OGS-398 — vai thật CEO / Tài chính, không xét quyền money.collected.view, Admin không tự có)
//    mới tính khối Tài chính; không được xem → finance = null và KHÔNG có số tiền nào trong dữ liệu gửi ra trình duyệt (bảng dự án / Doanh thu
//    theo HĐ của Tổng quan cũ không gửi nữa).
//  - OGS-447: Đã thu / Còn phải thu theo mọi hóa đơn của khách (loadCustomerInvoiceMoney — cùng điều kiện lọc khách của tab Tài chính, kể cả
//    hóa đơn chưa gắn hợp đồng); Giá trị HĐ vẫn theo hợp đồng của các dự án đang chạy (loadClientsOverview).
//  - Việc: cùng nguồn với tab Công việc (loadClientsWorkTree — khối việc của vai + readableWorkItemWhere).
//  - Working link: cùng nguồn với tab Working link (dòng Internal đã cắt theo vai).
//  - Dự án / HĐ đã ký: dự án gắn khách (crm_customer_project) người xem mở được, kể cả đã kết thúc.
//  - OGS-394: statusRule cho dải trạng thái (CEO? khách cũ?) — máy chủ kiểm lại khi lưu (setCustomerStatus).

export async function loadClient360(
  session: AuthSession,
  spaceId: string,
  viewer: Pick<ClientsViewer, "canSeeClientFinance" | "workAreas">,
  rows: readonly ClientRow[],
  customerId: string,
): Promise<Client360Data | null> {
  const row = rows.find((r) => r.id === customerId);
  if (!row) return null;
  const isCeo = isStatusCeo(session.user.workScope, session.user.role === "SYSTEM");
  const [overview, work, links, projectLinks, legacy, invoiceMoney] = await Promise.all([
    loadClientsOverview(session, [row], row.id, viewer.canSeeClientFinance),
    loadClientsWorkTree(session, rows, [row.id], { areas: viewer.workAreas }),
    loadCustomerWorkingLinks(session, spaceId, rows, row.id),
    db.crmCustomerProject.findMany({ where: { customerId: row.id }, select: { projectId: true } }),
    // CEO chọn mọi ô — không cần đọc "khách cũ".
    isCeo ? Promise.resolve(false) : loadIsLegacyClient(db, row.id),
    // Không được xem tiền → không đọc hóa đơn.
    viewer.canSeeClientFinance ? loadCustomerInvoiceMoney([row.id]) : Promise.resolve(null),
  ]);
  if (overview.kind !== "ok" || !links) return null;
  const readable = await readableProjectIds(
    session,
    projectLinks.map((l) => l.projectId),
  );
  const contracts =
    readable.size === 0
      ? []
      : await db.finContract.findMany({ where: { projectId: { in: [...readable] }, kind: "CONTRACT" }, select: { kind: true, status: true, projectId: true } });
  const signed = contracts.filter(isSignedMainContract);
  const signedProjectIds = new Set(signed.flatMap((c) => (c.projectId ? [c.projectId] : [])));
  const today = vnToday();
  const linkSummary = workingLinkSummary(links.columns, links.rows);
  const brands = overview.overview.brands;
  return {
    client: { id: row.id, name: row.name, code: row.code, status: row.status, picName: row.pic?.name ?? null },
    facts: {
      brandNames: brandNamesFact(brands.map((b) => b.name)),
      projects: readable.size,
      signedContracts: signed.length,
      activeLinks: linkSummary.active,
    },
    finance: viewer.canSeeClientFinance ? clientFinance(overview.overview.totals.contractValue, invoiceMoney?.get(row.id) ?? EMPTY_CUSTOMER_INVOICE_MONEY) : null,
    progress: workProgress(work.tasks, today),
    focus: focusTasks(work.tasks, today),
    links: linkSummary,
    brands: client360Brands(brands, signedProjectIds),
    workTruncated: work.truncated,
    statusRule: { isCeo, legacy },
  };
}
