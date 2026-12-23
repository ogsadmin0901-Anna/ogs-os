import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isSystemAdmin } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import type { Ymd } from "@/lib/calendar-time";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { buildClientOverview, mapProjectCustomers, revenuePeriod, type ClientOverview } from "@/lib/ceo/ceo-clients-model";

// Đọc dữ liệu tab "Client Overview" (OGS-190). Server-only, KHÔNG "use server" — trang /ceo đã kiểm quyền khung trước khi gọi.
// Phạm vi khách = cùng phạm vi màn Clients: khách ở mọi space CRM người xem là thành viên (Admin: mọi space CRM) và khách người xem mở được
// theo vai trò (customerViewWhere — OGS-174). Doanh thu chỉ đọc khi người xem có finance.view.

const dbDate = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);
const ymdOf = (d: Date | null): Ymd | null => (d ? d.toISOString().slice(0, 10) : null);

/** Trần an toàn (vượt → log, chỉ dùng chừng này dòng). */
const CAP = 20000;
function warnCap(kind: string, n: number) {
  if (n > CAP) console.warn(`[ceo-clients] ${kind} vượt trần ${CAP} dòng — chỉ dùng ${CAP} dòng đầu`);
}

async function readableCrmSpaces(session: AuthSession): Promise<{ id: string; createdAt: number }[]> {
  const where: Prisma.SpaceWhereInput = isSystemAdmin(session) ? { type: "CRM" } : { type: "CRM", members: { some: { userId: session.user.id } } };
  const rows = await db.space.findMany({ where, select: { id: true, createdAt: true } });
  return rows.map((r) => ({ id: r.id, createdAt: r.createdAt.getTime() }));
}

/** Hóa đơn loại Doanh thu trong kỳ + dự án → khách của các hóa đơn đó. */
async function loadRevenue(today: Ymd) {
  const period = revenuePeriod(today);
  const rows = await db.finInvoice.findMany({
    where: { revenueType: "REVENUE", issueDate: { gte: dbDate(period.from), lte: dbDate(period.to) } },
    select: { id: true, amountExVat: true, issueDate: true, revenueType: true, projectId: true, contract: { select: { projectId: true } } },
    orderBy: { id: "asc" },
    take: CAP + 1,
  });
  warnCap("invoices", rows.length);
  const invoices = rows.slice(0, CAP).map((r) => ({
    id: r.id,
    amountExVat: Number(r.amountExVat),
    issueYmd: ymdOf(r.issueDate),
    revenueType: r.revenueType,
    // OGS-203: dự án lưu ở hóa đơn; hóa đơn cũ / "Không gắn" hợp đồng → dự án của hợp đồng (nếu có).
    projectId: r.projectId ?? r.contract?.projectId ?? null,
  }));
  const projectIds = [...new Set(invoices.flatMap((i) => (i.projectId ? [i.projectId] : [])))];
  if (projectIds.length === 0) return { invoices, projectCustomer: new Map<string, string>() };
  const [links, projects] = await Promise.all([
    db.crmCustomerProject.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, customerId: true, createdAt: true } }),
    db.spaceProject.findMany({ where: { id: { in: projectIds }, annexId: { not: null } }, select: { id: true, annex: { select: { clientId: true } } } }),
  ]);
  const projectCustomer = mapProjectCustomers(
    links.map((l) => ({ projectId: l.projectId, customerId: l.customerId, createdAt: l.createdAt.getTime() })),
    projects.flatMap((p) => (p.annex ? [{ projectId: p.id, customerId: p.annex.clientId }] : [])),
  );
  return { invoices, projectCustomer };
}

/** Dữ liệu tab Client Overview: bảng theo 5 trạng thái + Tổng cộng + link danh sách khách đã lọc. */
export async function loadClientOverview(session: AuthSession, today: Ymd, canViewMoney: boolean): Promise<ClientOverview> {
  const spaces = await readableCrmSpaces(session);
  const spaceIds = spaces.map((s) => s.id);
  if (spaceIds.length === 0) {
    return buildClientOverview({ customers: [], invoices: [], projectCustomer: new Map(), catalog: [], spaces: [], today, canViewMoney });
  }
  const [customers, catalog, revenue] = await Promise.all([
    db.crmCustomer.findMany({
      where: { AND: [{ spaceId: { in: spaceIds } }, customerViewWhere(session.user.workScope)] },
      select: { id: true, spaceId: true, status: true },
      orderBy: { id: "asc" },
      take: CAP + 1,
    }),
    db.crmProfileStatus.findMany({ where: { spaceId: { in: spaceIds } }, select: { id: true, spaceId: true, name: true } }),
    canViewMoney ? loadRevenue(today) : Promise.resolve({ invoices: [], projectCustomer: new Map<string, string>() }),
  ]);
  warnCap("customers", customers.length);
  return buildClientOverview({
    customers: customers.slice(0, CAP),
    invoices: revenue.invoices,
    projectCustomer: revenue.projectCustomer,
    catalog,
    spaces,
    today,
    canViewMoney,
  });
}
