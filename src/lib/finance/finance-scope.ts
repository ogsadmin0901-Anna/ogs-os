import type { Prisma } from "@prisma/client";
import { FIN_NONE } from "@/lib/finance/finance-filter-model";

// Lọc Client / Brand của Finance V6.3 (OGS-201) — điều kiện Prisma THUẦN (không đụng DB), dùng chung trang /finance, tab P&L và file xuất.
// Không đổi DB (Anna 21/12, Q4): Client / Brand của hóa đơn, khoản chi, hợp đồng, việc suy ra qua DỰ ÁN gắn với nó:
//  - Hóa đơn → hợp đồng → dự án. Khoản chi → hợp đồng (nếu có) → dự án. Việc → nhóm dự án (epic) của việc hoặc của việc cha → dự án.
//  - Brand của dự án = nhãn của phụ lục V6.3 cấp ra dự án đó (space_project.annex_id hoặc annexes.project_id — OGS-177).
//  - Client của dự án = khách gắn dự án (crm_customer_project — như tab P&L / hồ sơ khách) hoặc khách của phụ lục cấp ra dự án.
//  - "Không gắn" (FIN_NONE) = không suy ra được: không có dự án, hoặc dự án không có Brand / Client.
// Test: finance-scope.test.ts.

export interface ScopeFilter {
  client: string | null;
  brand: string | null;
}

/** Dự án có Brand = `brandId`. */
function projectBrandIs(brandId: string): Prisma.SpaceProjectWhereInput {
  return { OR: [{ annex: { is: { brandId } } }, { issuedAnnex: { is: { brandId } } }] };
}

/** Dự án có Brand (bất kỳ). */
const PROJECT_HAS_BRAND: Prisma.SpaceProjectWhereInput = { OR: [{ annex: { isNot: null } }, { issuedAnnex: { isNot: null } }] };

/** Dự án có Client = `customerId`. */
function projectClientIs(customerId: string): Prisma.SpaceProjectWhereInput {
  return {
    OR: [{ crmCustomerLinks: { some: { customerId } } }, { annex: { is: { clientId: customerId } } }, { issuedAnnex: { is: { clientId: customerId } } }],
  };
}

/** Dự án có Client (bất kỳ). */
const PROJECT_HAS_CLIENT: Prisma.SpaceProjectWhereInput = {
  OR: [{ crmCustomerLinks: { some: {} } }, { annex: { isNot: null } }, { issuedAnnex: { isNot: null } }],
};

/**
 * Điều kiện trên "dự án của bản ghi" cho từng ô đang lọc: `match` = dự án phải khớp; `none` = bản ghi KHÔNG được có dự án mang
 * Client / Brand (gồm cả bản ghi không có dự án).
 */
type ProjectCondition = { kind: "match"; where: Prisma.SpaceProjectWhereInput } | { kind: "none"; has: Prisma.SpaceProjectWhereInput };

export function projectConditions(f: ScopeFilter): ProjectCondition[] {
  const out: ProjectCondition[] = [];
  if (f.client) out.push(f.client === FIN_NONE ? { kind: "none", has: PROJECT_HAS_CLIENT } : { kind: "match", where: projectClientIs(f.client) });
  if (f.brand) out.push(f.brand === FIN_NONE ? { kind: "none", has: PROJECT_HAS_BRAND } : { kind: "match", where: projectBrandIs(f.brand) });
  return out;
}

/** Hợp đồng theo Client / Brand (qua dự án của hợp đồng). null = không lọc. */
export function contractScope(f: ScopeFilter): Prisma.FinContractWhereInput | null {
  const conds = projectConditions(f);
  if (conds.length === 0) return null;
  return {
    AND: conds.map((c): Prisma.FinContractWhereInput => (c.kind === "match" ? { project: { is: c.where } } : { NOT: { project: { is: c.has } } })),
  };
}

/** Hóa đơn (luôn có hợp đồng). */
export function invoiceScope(f: ScopeFilter): Prisma.FinInvoiceWhereInput | null {
  const c = contractScope(f);
  return c ? { contract: { is: c } } : null;
}

/** Khoản chi: không gắn hợp đồng = không có dự án → chỉ khớp khi mọi ô đang lọc là "Không gắn". */
export function expenseScope(f: ScopeFilter): Prisma.FinExpenseWhereInput | null {
  const c = contractScope(f);
  if (!c) return null;
  const allNone = projectConditions(f).every((x) => x.kind === "none");
  return allNone ? { OR: [{ contractId: null }, { contract: { is: c } }] } : { contract: { is: c } };
}

/** Việc: dự án = dự án của nhóm (epic) chính việc đó hoặc của việc cha. */
export function workItemScope(f: ScopeFilter): Prisma.WorkItemWhereInput | null {
  const conds = projectConditions(f);
  if (conds.length === 0) return null;
  const viaProject = (p: Prisma.SpaceProjectWhereInput): Prisma.WorkItemWhereInput => ({
    OR: [{ projectGroup: { is: { project: { is: p } } } }, { parent: { is: { projectGroup: { is: { project: { is: p } } } } } }],
  });
  return { AND: conds.map((c) => (c.kind === "match" ? viaProject(c.where) : { NOT: viaProject(c.has) })) };
}

/** Gộp điều kiện (bỏ null) bằng AND — không spread để không ghi đè khoá của nhau. */
export function andWhere<T extends object>(...parts: (T | null | undefined)[]): T {
  const list = parts.filter((p): p is T => !!p && Object.keys(p).length > 0);
  if (list.length === 0) return {} as T;
  if (list.length === 1) return list[0];
  return { AND: list } as T;
}
