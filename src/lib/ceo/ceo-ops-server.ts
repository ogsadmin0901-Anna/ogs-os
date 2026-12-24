import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { ApprovalError, type ApprovalItem } from "@/lib/approvals/approval-model";
import { listMyApprovals } from "@/lib/approvals/approval-server";
import type { Ymd } from "@/lib/calendar-time";
import { isAllMonths, monthBounds, type OpsBudgetFact, type OpsContractFact, type OpsFacts, type OpsInvoiceFact, type OpsQuery } from "@/lib/ceo/ceo-ops-model";

// Đọc dữ liệu tab "Điều hành" (OGS-190). Server-only, KHÔNG "use server" — trang /ceo đã kiểm quyền khung (ceo.overview | ceo.view) và
// finance.view TRƯỚC khi gọi loadOpsFacts (người thiếu finance.view không đọc số tiền nào). DB chỉ thu hẹp theo tháng + trạng thái HĐ
// (Tất cả tháng — OGS-240: không thu hẹp theo ngày); quyết định cuối (dòng nào vào thẻ) nằm ở ceo-ops-model.ts.

/** @db.Date ↔ "YYYY-MM-DD". */
const dbDate = (ymd: Ymd): Date => new Date(`${ymd}T00:00:00.000Z`);
const ymdOf = (d: Date | null | undefined): Ymd | null => (d ? d.toISOString().slice(0, 10) : null);
const vnYmdOf = (d: Date): Ymd => new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Trần an toàn mỗi loại bản ghi (vượt → log, chỉ dùng chừng này dòng). */
const CAP = 20000;
function warnCap(kind: string, n: number) {
  if (n > CAP) console.warn(`[ceo-ops] ${kind} vượt trần ${CAP} dòng — chỉ dùng ${CAP} dòng đầu`);
}

async function loadContracts(q: OpsQuery): Promise<OpsContractFact[]> {
  const signedDate: Prisma.DateTimeNullableFilter = isAllMonths(q.month)
    ? { not: null }
    : { gte: dbDate(monthBounds(q.month).from), lte: dbDate(monthBounds(q.month).to) };
  const rows = await db.finContract.findMany({
    where: { signedDate, ...(q.status ? { status: q.status } : {}) },
    select: { id: true, code: true, title: true, kind: true, status: true, signedDate: true, valueExVat: true },
    orderBy: [{ signedDate: "asc" }, { code: "asc" }],
    take: CAP + 1,
  });
  warnCap("contracts", rows.length);
  return rows.slice(0, CAP).map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    kind: r.kind,
    status: r.status,
    signedYmd: ymdOf(r.signedDate),
    valueExVat: Number(r.valueExVat),
  }));
}

/** Hóa đơn xuất đến hết tháng (Còn phải thu) + hóa đơn có chặng nối giao dịch ngân hàng trong tháng (Đã thu), kèm mọi chặng thu. */
async function loadInvoices(q: OpsQuery): Promise<OpsInvoiceFact[]> {
  const and: Prisma.FinInvoiceWhereInput[] = [];
  if (isAllMonths(q.month)) {
    // Tất cả tháng: hóa đơn đã xuất (Còn phải thu tới hôm nay — model lọc tiếp) + hóa đơn có chặng đã nối giao dịch ngân hàng (Đã thu).
    and.push({ OR: [{ issueDate: { not: null } }, { legs: { some: { bankTransaction: { isNot: null } } } }] });
  } else {
    const { from, to } = monthBounds(q.month);
    and.push({
      OR: [
        { issueDate: { lte: dbDate(to) } },
        { legs: { some: { bankTransaction: { is: { date: { gte: dbDate(from), lte: dbDate(to) } } } } } },
      ],
    });
  }
  if (q.status) and.push({ contract: { status: q.status } });
  const rows = await db.finInvoice.findMany({
    where: { AND: and },
    select: {
      id: true,
      code: true,
      issueDate: true,
      dueDate: true,
      amountExVat: true,
      vatRate: true,
      contract: { select: { code: true, status: true } },
      legs: { select: { id: true, route: true, amount: true, bankTransaction: { select: { code: true, date: true, direction: true } } } },
    },
    orderBy: [{ issueDate: "asc" }, { code: "asc" }],
    take: CAP + 1,
  });
  warnCap("invoices", rows.length);
  return rows.slice(0, CAP).map((r) => ({
    id: r.id,
    code: r.code,
    // OGS-203: hóa đơn "Không gắn" hợp đồng → không có mã / trạng thái hợp đồng.
    contractCode: r.contract?.code ?? "—",
    contractStatus: r.contract?.status ?? "",
    issueYmd: ymdOf(r.issueDate),
    dueYmd: ymdOf(r.dueDate),
    amountExVat: Number(r.amountExVat),
    vatRate: Number(r.vatRate),
    legs: r.legs.map((l) => ({
      id: l.id,
      route: l.route,
      amount: Number(l.amount),
      bankDirection: l.bankTransaction?.direction ?? null,
      bankYmd: ymdOf(l.bankTransaction?.date),
      bankCode: l.bankTransaction?.code ?? null,
    })),
  }));
}

/** Ngân sách đã duyệt của kỳ = tháng (OGS-178; Tất cả tháng: mọi kỳ) + yêu cầu chi của từng ngân sách. */
async function loadBudgets(q: OpsQuery): Promise<OpsBudgetFact[]> {
  const and: Prisma.BudgetWhereInput[] = [{ status: "APPROVED" }];
  if (!isAllMonths(q.month)) and.push({ period: q.month });
  if (q.status) and.push({ project: { OR: [{ finContracts: { some: { status: q.status } } }, { contract: { is: { status: q.status } } }] } });
  const rows = await db.budget.findMany({
    where: { AND: and },
    select: {
      id: true,
      period: true,
      status: true,
      amountLimit: true,
      project: { select: { name: true, finContracts: { select: { status: true } }, contract: { select: { status: true } } } },
      plan: { select: { brand: { select: { name: true, customer: { select: { id: true, name: true, spaceId: true } } } } } },
      spendRequests: {
        select: { id: true, item: true, amount: true, result: true, decidedAt: true, requestedBy: { select: { name: true } } },
        orderBy: { decidedAt: "asc" },
      },
    },
    orderBy: { id: "asc" },
    take: CAP + 1,
  });
  warnCap("budgets", rows.length);
  return rows.slice(0, CAP).map((r) => {
    const customer = r.plan.brand.customer;
    return {
      id: r.id,
      period: r.period,
      status: r.status,
      amountLimit: Number(r.amountLimit),
      projectName: r.project.name,
      brandName: r.plan.brand.name,
      customerName: customer?.name ?? null,
      href: customer ? `/spaces/${customer.spaceId}/customers/${customer.id}` : null,
      contractStatuses: [...r.project.finContracts.map((c) => c.status), ...(r.project.contract ? [r.project.contract.status] : [])],
      spends: r.spendRequests.map((s) => ({
        id: s.id,
        item: s.item,
        amount: Number(s.amount),
        result: s.result,
        decidedYmd: vnYmdOf(s.decidedAt),
        requesterName: s.requestedBy?.name ?? null,
      })),
    };
  });
}

/** Mọi dữ liệu tiền của tab (chỉ gọi khi người xem có finance.view). */
export async function loadOpsFacts(q: OpsQuery): Promise<OpsFacts> {
  const [contracts, invoices, budgets] = await Promise.all([loadContracts(q), loadInvoices(q), loadBudgets(q)]);
  return { contracts, invoices, budgets };
}

/**
 * Khối "Chờ CEO duyệt": gọi ĐÚNG hàm nguồn của nút "Chờ tôi duyệt" (OGS-179 — listMyApprovals) → số dòng = số trên nút. Người xem không
 * có hàng chờ duyệt (approvalViewerOf trả null → 403) → null (khối hiện "Chưa có").
 */
export async function loadCeoApprovals(session: AuthSession): Promise<{ count: number; items: ApprovalItem[] } | null> {
  try {
    return await listMyApprovals(session);
  } catch (err) {
    if (err instanceof ApprovalError && err.httpStatus === 403) return null;
    throw err;
  }
}
