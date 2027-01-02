import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { can } from "@/lib/rbac/can";
import { invoiceFacts } from "@/lib/finance/finance-formulas";
import { vnDateOnly } from "@/lib/vn-time";
import {
  contractValueOf,
  cutCollectedMoney,
  MONEY_COLLECTED_PERMISSION,
  type ContractFact,
  type MoneyCut,
  type OverviewMoney,
} from "@/lib/crm/customer-overview-model";
import { heldMoneyKind } from "@/lib/crm/clients-overview-model";
import { invoiceClientsWhere } from "@/lib/finance/finance-scope";
import { sumCustomerInvoiceMoney, type CustomerInvoiceMoney, type ProjectClients } from "@/lib/crm/customer-invoice-money-model";

// OGS-170 — số tiền của khách / dự án (server-only, KHÔNG tự kiểm quyền xem khách — nơi gọi đã lọc khách theo customerViewWhere).
// Giá trị HĐ, Đã thu, Còn phải thu, Ngân sách theo dự án gắn khách (bảng nối crm_customer_project — OGS-61). Đã thu / Còn phải thu cộng theo
// hoá đơn của mọi HĐ / phụ lục của dự án, cùng công thức công nợ Finance (invoiceFacts — như loadCustomerFinance). Cắt theo quyền:
// customer-overview-model.ts (cutCollectedMoney).

/** Người xem có quyền money.collected.view (kiểm qua rbac/can.ts — Admin hệ thống có qua bypass, nhiều vai trò lấy quyền rộng nhất). */
export function viewerCanSeeMoney(userId: string): Promise<boolean> {
  return can(userId, MONEY_COLLECTED_PERMISSION);
}

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

export interface ProjectMoney {
  contracts: ContractFact[];
  /** Đã thu của mọi hóa đơn (gồm cả Đặt cọc, Thu hộ) — ý nghĩa cũ, trang dự án / Excel khách dùng nguyên. */
  received: number;
  outstanding: number;
  /** OGS-378: phần `received` nằm trên hóa đơn Đặt cọc / Thu hộ (TK 3388) — Client 360 và Tổng quan danh mục trừ ra (clientFinance). */
  depositReceived: number;
  collectionReceived: number;
}

/** HĐ + phụ lục (status, giá trị, ngày ký) và Đã thu / Còn phải thu (+ phần Đặt cọc / Thu hộ — OGS-378) theo từng dự án. Dự án không có HĐ → không có trong Map. */
export async function loadProjectMoney(projectIds: readonly string[]): Promise<Map<string, ProjectMoney>> {
  const out = new Map<string, ProjectMoney>();
  if (projectIds.length === 0) return out;
  const today = vnDateOnly();
  const rows = await db.finContract.findMany({
    // Phụ lục bắt buộc có dự án (finance-model.ts annexNeedsProject) → lọc theo projectId là đủ.
    where: { projectId: { in: [...projectIds] } },
    select: {
      id: true,
      kind: true,
      status: true,
      valueExVat: true,
      signedDate: true,
      createdAt: true,
      projectId: true,
      invoices: {
        select: {
          amountExVat: true,
          vatRate: true,
          dueDate: true,
          revenueType: true,
          legs: { select: { route: true, amount: true, bankTransaction: { select: { direction: true } } } },
        },
      },
    },
  });
  for (const c of rows) {
    if (!c.projectId) continue;
    const m = out.get(c.projectId) ?? { contracts: [], received: 0, outstanding: 0, depositReceived: 0, collectionReceived: 0 };
    m.contracts.push({ id: c.id, kind: c.kind, status: c.status, valueExVat: num(c.valueExVat), signedDate: ymd(c.signedDate), createdAt: c.createdAt.toISOString() });
    for (const inv of c.invoices) {
      const f = invoiceFacts(
        {
          amountExVat: num(inv.amountExVat),
          vatRate: num(inv.vatRate),
          dueDate: inv.dueDate,
          legs: inv.legs.map((l) => ({ route: l.route, amount: num(l.amount), bankDirection: l.bankTransaction?.direction ?? null })),
        },
        today,
      );
      m.received += f.received;
      m.outstanding += f.outstanding;
      const held = heldMoneyKind(inv.revenueType);
      if (held === "deposit") m.depositReceived += f.received;
      else if (held === "collection") m.collectionReceived += f.received;
    }
    out.set(c.projectId, m);
  }
  return out;
}

/** Khách suy ra từ 1 dự án (như projectClientIs của finance-scope.ts): khách gắn dự án + khách của phụ lục cấp ra dự án. */
const PROJECT_CLIENTS_SELECT = {
  crmCustomerLinks: { select: { customerId: true }, orderBy: [{ createdAt: "asc" }, { customerId: "asc" }] },
  annex: { select: { clientId: true } },
  issuedAnnex: { select: { clientId: true } },
} satisfies Prisma.SpaceProjectSelect;

type ProjectClientsRow = Prisma.SpaceProjectGetPayload<{ select: typeof PROJECT_CLIENTS_SELECT }>;

const projectClients = (p: ProjectClientsRow | null | undefined): ProjectClients | null =>
  p
    ? {
        customerIds: [
          ...p.crmCustomerLinks.map((l) => l.customerId),
          ...(p.annex?.clientId ? [p.annex.clientId] : []),
          ...(p.issuedAnnex?.clientId ? [p.issuedAnnex.clientId] : []),
        ],
      }
    : null;

/**
 * OGS-447 — Đã thu / Còn phải thu (+ phần Đặt cọc / Thu hộ) theo MỌI hóa đơn của từng khách, kể cả hóa đơn chưa gắn hợp đồng: tập hóa đơn =
 * điều kiện lọc Client của tab Tài chính (invoiceClientsWhere), mỗi hóa đơn tính 1 lần (customer-invoice-money-model.ts). Không kiểm quyền —
 * nơi gọi đã lọc khách theo phạm vi xem và chỉ gọi cho người được xem tiền.
 */
export async function loadCustomerInvoiceMoney(customerIds: readonly string[]): Promise<Map<string, CustomerInvoiceMoney>> {
  if (customerIds.length === 0) return new Map();
  const rows = await db.finInvoice.findMany({
    where: invoiceClientsWhere(customerIds),
    select: {
      customerId: true,
      revenueType: true,
      amountExVat: true,
      vatRate: true,
      dueDate: true,
      legs: { select: { route: true, amount: true, bankTransaction: { select: { direction: true } } } },
      project: { select: PROJECT_CLIENTS_SELECT },
      contract: { select: { project: { select: PROJECT_CLIENTS_SELECT } } },
    },
  });
  return sumCustomerInvoiceMoney(
    rows.map((inv) => ({
      customerId: inv.customerId,
      revenueType: inv.revenueType,
      amountExVat: num(inv.amountExVat),
      vatRate: num(inv.vatRate),
      dueDate: inv.dueDate,
      legs: inv.legs.map((l) => ({ route: l.route, amount: num(l.amount), bankDirection: l.bankTransaction?.direction ?? null })),
      project: projectClients(inv.project),
      contractProject: projectClients(inv.contract?.project),
    })),
    customerIds,
    vnDateOnly(),
  );
}

/**
 * Số tổng tiền của nhiều khách (Excel khách, MCP): Giá trị HĐ + (có quyền) Đã thu, Còn phải thu, Ngân sách. Ngân sách = tổng approvedBudget
 * của các dự án gắn khách (không dự án nào có → null). Đã cắt theo `canSee`.
 */
export async function loadCustomerMoneyTotals(customerIds: readonly string[], canSee: boolean): Promise<Map<string, MoneyCut<OverviewMoney>>> {
  const out = new Map<string, MoneyCut<OverviewMoney>>();
  if (customerIds.length === 0) return out;
  const links = await db.crmCustomerProject.findMany({
    where: { customerId: { in: [...customerIds] } },
    select: { customerId: true, project: { select: { id: true, approvedBudget: true } } },
  });
  const money = await loadProjectMoney([...new Set(links.map((l) => l.project.id))]);
  const byCustomer = new Map<string, (typeof links)[number]["project"][]>();
  for (const l of links) byCustomer.set(l.customerId, [...(byCustomer.get(l.customerId) ?? []), l.project]);
  for (const id of customerIds) {
    const projects = byCustomer.get(id) ?? [];
    const budgets = projects.flatMap((p) => (p.approvedBudget == null ? [] : [p.approvedBudget]));
    const totals: OverviewMoney = { contractValue: 0, received: 0, outstanding: 0, budget: budgets.length > 0 ? budgets.reduce((s, b) => s + b, 0) : null };
    for (const p of projects) {
      const m = money.get(p.id);
      if (!m) continue;
      totals.contractValue += contractValueOf(m.contracts);
      totals.received += m.received;
      totals.outstanding += m.outstanding;
    }
    out.set(id, cutCollectedMoney(totals, canSee));
  }
  return out;
}
