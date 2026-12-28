import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import { ceoPeriodRange, type CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { customerOfProject, loadPlanViewWithOverdue, projectCustomerSelect } from "@/lib/ceo/radar-server";
import {
  EFFECTIVE_CONTRACT_STATUSES,
  buildClientPortfolio,
  moneySourceOf,
  type ClientPortfolio,
  type PortfolioContractFact,
  type PortfolioMoneySource,
} from "@/lib/ceo/ceo-clients-model";

// Đọc dữ liệu tab 4 «Danh mục khách hàng» (OGS-190 → OGS-341). Server-only, KHÔNG "use server". CHỈ ĐỌC.
// Trang /ceo đã kiểm cổng CEO (canUseCeoRadar) trước khi gọi. Phạm vi khách = MỌI khách của mọi space CRM (Q1-A).
// Số tiền KHÔNG có luật thứ hai: gọi đúng PlanView của Tab 1 (loadPlanViewWithOverdue — Revenue Actual khối D, Client Cashflow khối E, Tier
// khối A) chỉ khi người xem có finance.view. Hợp đồng → khách nối bằng đúng luật của Tab 1 (customerOfProject). Lỗi đọc Finance / hợp đồng →
// ô đó «Chưa có dữ liệu», tab không sập.

const dbDate = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);

/** Trần an toàn (vượt → log, chỉ dùng chừng này dòng). */
const CAP = 20000;
function warnCap(kind: string, n: number) {
  if (n > CAP) console.warn(`[ceo-clients] ${kind} vượt trần ${CAP} dòng — chỉ dùng ${CAP} dòng đầu`);
}

function soft<T>(label: string, p: Promise<T>): Promise<T | null> {
  return p.catch((err: unknown) => {
    console.error(`[ceo-clients] không đọc được ${label}`, err);
    return null;
  });
}

async function loadMoney(session: AuthSession, period: CeoPeriod): Promise<PortfolioMoneySource | null> {
  const { plan, overdueCustomerIds } = await loadPlanViewWithOverdue(session, period);
  return moneySourceOf(plan, overdueCustomerIds);
}

/** Hợp đồng còn hiệu lực, ngày kết thúc ≥ hôm nay → khách (dự án của hợp đồng, hoặc dự án cấp từ hợp đồng). */
async function loadContracts(today: Ymd): Promise<PortfolioContractFact[]> {
  const rows = await db.finContract.findMany({
    where: { status: { in: [...EFFECTIVE_CONTRACT_STATUSES] }, endDate: { gte: dbDate(today) } },
    select: { status: true, endDate: true, project: { select: projectCustomerSelect }, issuedProject: { select: projectCustomerSelect } },
    take: CAP + 1,
  });
  warnCap("contracts", rows.length);
  return rows.slice(0, CAP).flatMap((r) => {
    const c = customerOfProject(r.project) ?? customerOfProject(r.issuedProject);
    return c ? [{ customerId: c.id, status: r.status, endYmd: r.endDate ? r.endDate.toISOString().slice(0, 10) : null }] : [];
  });
}

/** Dữ liệu tab Danh mục khách hàng theo kỳ chung. `canViewMoney` = finance.view (không có → không đọc số tiền nào). */
export async function loadClientPortfolio(session: AuthSession, period: CeoPeriod, today: Ymd, canViewMoney: boolean): Promise<ClientPortfolio> {
  const range = ceoPeriodRange(period);
  const [spaces, money, contracts] = await Promise.all([
    db.space.findMany({ where: { type: "CRM" }, select: { id: true, createdAt: true } }),
    canViewMoney ? soft("số tiền Tab 1", loadMoney(session, period)) : Promise.resolve(null),
    soft("hợp đồng", loadContracts(today)),
  ]);
  const spaceIds = spaces.map((s) => s.id);
  // Khách có doanh thu ở Tab 1 mà nằm ngoài space CRM (dữ liệu cũ) vẫn có dòng riêng — không rơi vào «Chưa gắn khách».
  const extraIds = money ? money.rows.flatMap((r) => (r.customerId ? [r.customerId] : [])) : [];
  const [customers, catalog, deals] = await Promise.all([
    db.crmCustomer.findMany({
      where: { OR: [{ spaceId: { in: spaceIds } }, ...(extraIds.length ? [{ id: { in: extraIds } }] : [])] },
      select: {
        id: true,
        spaceId: true,
        name: true,
        code: true,
        status: true,
        createdAt: true,
        ownerId: true,
        owner: { select: { name: true } },
        brands: { where: { archivedAt: null }, select: { name: true }, orderBy: { name: "asc" } },
      },
      orderBy: { id: "asc" },
      take: CAP + 1,
    }),
    db.crmProfileStatus.findMany({ where: { spaceId: { in: spaceIds } }, select: { id: true, spaceId: true, name: true } }),
    db.workItem.findMany({
      where: { spaceId: { in: spaceIds }, workItemType: { name: "Deal" } },
      select: { status: true, dealValue: true, stage: { select: { name: true, phase: true } } },
      take: CAP + 1,
    }),
  ]);
  warnCap("customers", customers.length);
  warnCap("deals", deals.length);
  return buildClientPortfolio({
    customers: customers.slice(0, CAP).map((c) => ({
      id: c.id,
      spaceId: c.spaceId,
      name: c.name,
      code: c.code,
      status: c.status,
      picId: c.ownerId,
      picName: c.owner?.name ?? null,
      createdYmd: vnYmd(c.createdAt),
      brands: c.brands.map((b) => b.name),
    })),
    deals: deals.slice(0, CAP).map((d) => ({ workStatus: d.status, stageName: d.stage?.name ?? null, stagePhase: d.stage?.phase ?? null, value: d.dealValue })),
    contracts,
    money,
    canViewMoney,
    catalog,
    spaces: spaces.map((s) => ({ id: s.id, createdAt: s.createdAt.getTime() })),
    range,
    today,
  });
}
