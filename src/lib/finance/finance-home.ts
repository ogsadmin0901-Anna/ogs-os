import "server-only";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { allowedSpaceWhere, isSystemAdmin, readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { parseV63Role, v63RoleKey } from "@/lib/rbac/v63-model";
import { hrFinHiddenSpaceWhere } from "@/lib/hr-fin/hr-fin-access";
import { workItemHref } from "@/lib/search/global-search-model";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { ymd } from "@/lib/finance/finance-model";
import { currentMonthRange, monthOfYmd } from "@/lib/finance/finance-filter-model";
import { andWhere, dbDay, receivableInvoiceWhere, receivedLegWhere, unpaidExpenseWhere } from "@/lib/finance/finance-scope";
import {
  FINANCE_HOME_LIST_LIMIT,
  bankBalanceByAccount,
  canOpenFinanceHome,
  dueSoonRange,
  payableTotal,
  pickAttentionInvoices,
  pickDueTasks,
  receivableTotal,
  recurringRunsInMonth,
  type AttentionInvoice,
  type BankBalance,
  type FinanceHomeSection,
  type FinanceHomeTask,
  type FinanceHomeView,
  type InvoiceFact,
  type RecurringRun,
} from "@/lib/finance/finance-home-model";

// Đọc dữ liệu Trang chủ Finance (W34 — OGS-197). Server-only, KHÔNG "use server". Trang /overview/finance và GET /api/v1/finance-home gọi
// canOpenFinanceHomeFor TRƯỚC khi đọc gì (không được → 403). Mỗi ô / thẻ đọc riêng, lỗi phần nào chỉ phần đó báo lỗi. Luật thuần + công
// thức: finance-home-model.ts. Phải thu / Phải trả / Số dư đọc CÙNG điều kiện với tab Dashboard /finance (finance-scope.ts) tại ngày Đến
// mặc định của Dashboard (cuối tháng hiện tại) — để số trên ô = số trên thẻ Dashboard khi mở /finance.

/** Trần an toàn số hóa đơn đọc về (vượt → log). */
const INVOICE_CAP = 20000;
const TEMPLATE_CAP = 500;

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));

export async function withFinanceSection<T>(what: string, load: () => Promise<T>): Promise<FinanceHomeSection<T>> {
  try {
    return { status: "ok", data: await load() };
  } catch (err) {
    console.error(`[finance-home] tải ${what} lỗi`, err);
    return { status: "error" };
  }
}

// ---------- Quyền ----------

/** Người gọi mở được Trang chủ Finance không: vai ceo / v63_ceo / v63_fin / accountant hoặc Admin, còn quyền Xem Finance; bot không. */
export async function canOpenFinanceHomeFor(session: AuthSession): Promise<boolean> {
  const [grants, roles] = await Promise.all([
    getUserGrants(session.user.id),
    db.userRoleAssignment.findMany({ where: { userId: session.user.id }, select: { role: { select: { key: true, isAdmin: true } } } }),
  ]);
  const v63 = parseV63Role(grants.v63Role);
  // Vai V6.3 lưu ở cột User.v63_role, đồng bộ sang role v63_* — tính cả 2 nơi để không sót CEO V6.3.
  const roleKeys = [...roles.map((r) => r.role.key), ...(v63 ? [v63RoleKey(v63)] : [])];
  return canOpenFinanceHome({
    isAdmin: grants.isAdmin || isSystemAdmin(session) || roles.some((r) => r.role.isAdmin),
    isSystem: grants.isSystem || session.user.role === "SYSTEM",
    roleKeys,
    canViewFinance: hasPermission(grants, "finance.view") || hasPermission(grants, "finance.manage"),
  });
}

/** Ngày tính 3 ô tiền = ngày Đến mặc định của tab Dashboard (cuối tháng hiện tại, giờ VN). */
export function financeHomeAsOf(now: Date): Ymd {
  return currentMonthRange(now).to;
}

// ---------- Phải thu + Công nợ cần chú ý (cùng 1 tập hóa đơn) ----------

/** Hóa đơn tính vào Phải thu tới ngày `asOf` + đã về OGS từng hóa đơn + khách (để hiện ở thẻ Công nợ). */
export async function loadReceivableInvoices(asOf: Ymd): Promise<InvoiceFact[]> {
  const where = receivableInvoiceWhere(asOf);
  const [invoices, received] = await Promise.all([
    db.finInvoice.findMany({
      where,
      select: {
        id: true,
        code: true,
        invoiceNo: true,
        dueDate: true,
        amountExVat: true,
        vatRate: true,
        // OGS-203: khách lưu ở hóa đơn đứng trước; hóa đơn cũ → suy qua dự án của hợp đồng như trước.
        customer: { select: { name: true } },
        contract: {
          select: {
            project: {
              select: {
                crmCustomerLinks: { select: { customer: { select: { name: true } } }, orderBy: { createdAt: "asc" }, take: 1 },
                annex: { select: { client: { select: { name: true } } } },
                issuedAnnex: { select: { client: { select: { name: true } } } },
              },
            },
          },
        },
      },
      orderBy: { code: "asc" },
      take: INVOICE_CAP,
    }),
    db.finInvoiceLeg.groupBy({
      by: ["invoiceId"],
      where: andWhere<Prisma.FinInvoiceLegWhereInput>(receivedLegWhere(asOf), { invoice: { is: where } }),
      _sum: { amount: true },
    }),
  ]);
  if (invoices.length >= INVOICE_CAP) console.warn(`[finance-home] hóa đơn chạm trần ${INVOICE_CAP} — Phải thu có thể thiếu`);
  const receivedOf = new Map(received.map((r) => [r.invoiceId, num(r._sum.amount)]));
  return invoices.map((i) => {
    const p = i.contract?.project;
    return {
      id: i.id,
      code: i.code,
      invoiceNo: i.invoiceNo,
      dueDate: ymd(i.dueDate),
      customerName: i.customer?.name ?? p?.crmCustomerLinks[0]?.customer.name ?? p?.annex?.client.name ?? p?.issuedAnnex?.client.name ?? null,
      amountExVat: num(i.amountExVat),
      vatRate: num(i.vatRate),
      received: receivedOf.get(i.id) ?? 0,
    };
  });
}

/** Như loadReceivableInvoices, đọc 1 lần mỗi request (ô Phải thu và thẻ Công nợ cần chú ý dùng chung). */
export const loadReceivableInvoicesOnce = cache(loadReceivableInvoices);

// ---------- Phải trả ----------

export async function loadPayableTotal(asOf: Ymd): Promise<number> {
  const rows = await db.finExpense.findMany({ where: unpaidExpenseWhere(asOf), select: { amountExVat: true, vatRate: true } });
  return payableTotal(rows.map((e) => ({ amountExVat: num(e.amountExVat), vatRate: num(e.vatRate) })));
}

// ---------- Số dư ngân hàng ----------

export async function loadBankBalance(asOf: Ymd): Promise<BankBalance> {
  const rows = await db.finBankTransaction.groupBy({ by: ["account", "direction"], where: { date: { lte: dbDay(asOf) } }, _sum: { amount: true } });
  return bankBalanceByAccount(rows.map((r) => ({ account: r.account, direction: r.direction, amount: num(r._sum.amount) })));
}

// ---------- Việc mở + Việc sắp đến hạn ----------

/** Việc chưa xong của Không gian Finance mà người xem được thấy (luật xem việc có sẵn — gồm việc Riêng tư của chính mình), mọi space. */
function openFinanceTaskWhere(session: AuthSession): Prisma.WorkItemWhereInput {
  return andWhere<Prisma.WorkItemWhereInput>(readableWorkItemWhere(session), { area: "FINANCE" }, { status: OPEN_STATUS });
}

export async function loadOpenTaskCount(session: AuthSession): Promise<number> {
  return db.workItem.count({ where: openFinanceTaskWhere(session) });
}

export async function loadDueTasks(session: AuthSession, today: Ymd): Promise<FinanceHomeTask[]> {
  const { from, to } = dueSoonRange(today);
  const items = await db.workItem.findMany({
    where: andWhere<Prisma.WorkItemWhereInput>(openFinanceTaskWhere(session), { deadline: { gte: dbDay(from), lte: dbDay(to) } }),
    select: { id: true, title: true, status: true, deadline: true, taskCode: true, taskNumber: true, spaceId: true, space: { select: { key: true } } },
    orderBy: [{ deadline: "asc" }, { createdAt: "asc" }],
    take: FINANCE_HOME_LIST_LIMIT,
  });
  return pickDueTasks(
    items.map((w) => ({
      id: w.id,
      code: w.taskCode ?? (w.space && w.taskNumber ? `${w.space.key}-${w.taskNumber}` : null),
      title: w.title,
      deadline: ymd(w.deadline),
      status: w.status,
      href: w.spaceId ? workItemHref(w.spaceId, w.id) : null,
    })),
    today,
  );
}

// ---------- Lịch định kỳ tháng này ----------

/** Mẫu việc định kỳ nhóm FIN (đang bật) ở các space HR & FIN người xem thấy được (thành viên; Admin: mọi space). */
export async function loadRecurringRuns(session: AuthSession, today: Ymd): Promise<RecurringRun[]> {
  const templates = await db.hrFinTemplate.findMany({
    where: {
      enabled: true,
      group: "FIN",
      cycle: { not: "ON_DEMAND" },
      space: andWhere<Prisma.SpaceWhereInput>({ type: "HR_FIN" }, allowedSpaceWhere(session), hrFinHiddenSpaceWhere(session)),
    },
    select: { id: true, name: true, cycle: true, dueMonthOffset: true, dueDay: true, spaceId: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    take: TEMPLATE_CAP,
  });
  return recurringRunsInMonth(
    templates.map((t) => ({
      id: t.id,
      name: t.name,
      cycle: t.cycle,
      dueMonthOffset: t.dueMonthOffset,
      dueDay: t.dueDay,
      href: `/spaces/${encodeURIComponent(t.spaceId)}/settings/recurring`,
    })),
    monthOfYmd(today),
  );
}

// ---------- Cả trang (API) ----------

/** Toàn bộ số liệu Trang chủ Finance — mỗi phần lỗi riêng. Gọi SAU canOpenFinanceHomeFor. */
export async function loadFinanceHome(session: AuthSession, now: Date = new Date()): Promise<FinanceHomeView> {
  const today = vnToday(now);
  const asOf = financeHomeAsOf(now);
  // Phải thu và Công nợ cần chú ý dùng chung 1 lần đọc hóa đơn.
  const invoicesP = loadReceivableInvoicesOnce(asOf);
  invoicesP.catch(() => undefined); // lỗi được báo ở từng phần (withFinanceSection), tránh cảnh báo promise bị từ chối không ai bắt.
  const invoices = () => invoicesP;
  const [receivable, payable, bank, openTasks, dueTasks, attention, recurring] = await Promise.all([
    withFinanceSection("receivable", async () => receivableTotal(await invoices())),
    withFinanceSection("payable", () => loadPayableTotal(asOf)),
    withFinanceSection("bank", () => loadBankBalance(asOf)),
    withFinanceSection("openTasks", () => loadOpenTaskCount(session)),
    withFinanceSection("dueTasks", () => loadDueTasks(session, today)),
    withFinanceSection<AttentionInvoice[]>("attention", async () => pickAttentionInvoices(await invoices(), today)),
    withFinanceSection("recurring", () => loadRecurringRuns(session, today)),
  ]);
  return { today, asOf, receivable, payable, bank, openTasks, dueTasks, attention, recurring };
}
