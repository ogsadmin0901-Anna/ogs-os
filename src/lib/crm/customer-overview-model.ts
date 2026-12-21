// OGS-170 — trang Overview của hồ sơ khách + ẩn số tiền đã thu theo quyền. THUẦN (không import db) — test: customer-overview-model.test.ts.
//  - Đã thu / Còn phải thu / Ngân sách chỉ người có quyền "money.collected.view" (V6.3: CEO, Finance; Admin hệ thống qua bypass) thấy.
//    Không có quyền → BỎ HẲN khoá received / outstanding / budget khỏi dữ liệu trả về (không trả 0 hay null — tránh hiểu nhầm "chưa thu").
//    Cùng cách customer-info-model.ts ẩn 3 trường hoá đơn (stripBillingFields). Dùng cho: loader Overview (web + GET /api/v1/clients/:id/overview),
//    tab Hợp đồng & Thanh toán (loadCustomerFinance), Excel khách, MCP get_customer.
//  - Giá trị HĐ = tổng valueExVat (chưa VAT) của HĐ + phụ lục, bỏ HĐ "Hủy". Ai xem được khách là thấy (Manager / Staff trong phạm vi).
//  - Status HĐ của dự án = status của HĐ CHÍNH (kind CONTRACT, không lấy phụ lục) mới nhất: ngày ký mới nhất trước (chưa ký xếp sau), rồi
//    ngày tạo mới nhất. Chưa có HĐ chính → null ("—").

import { CONTRACT_STATUSES, CONTRACT_STATUS_CODE, type ContractStatus } from "@/lib/finance/finance-catalog";

/** Quyền xem Đã thu, Còn phải thu, Ngân sách (OGS-166 catalog). */
export const MONEY_COLLECTED_PERMISSION = "money.collected.view";

/** Khoá số tiền bị bỏ khi người xem không có quyền money.collected.view. */
export const COLLECTED_MONEY_KEYS = ["received", "outstanding", "budget"] as const;
export type CollectedMoneyKey = (typeof COLLECTED_MONEY_KEYS)[number];

/** Status "Hủy" của HĐ — không cộng vào Giá trị HĐ. */
export const CANCELLED_CONTRACT_STATUS: ContractStatus = CONTRACT_STATUSES.find((s) => CONTRACT_STATUS_CODE[s] === "CANCELLED")!;

/**
 * Người xem có quyền xem Đã thu / Còn phải thu / Ngân sách không. `perms` = kết quả getEffectivePermissions ("ALL" = Admin hệ thống) hoặc
 * danh sách key quyền hiệu lực (nhiều vai trò → đã hợp quyền).
 */
export function canSeeMoney(perms: "ALL" | Iterable<string>): boolean {
  if (perms === "ALL") return true;
  for (const key of perms) if (key === MONEY_COLLECTED_PERMISSION) return true;
  return false;
}

/** Bản ghi đã cắt: không quyền thì không còn khoá received / outstanding / budget. */
export type MoneyCut<T> = Omit<T, CollectedMoneyKey> & Partial<Pick<T, Extract<keyof T, CollectedMoneyKey>>>;

/** Bỏ 3 khoá received / outstanding / budget khỏi 1 bản ghi khi không có quyền (có quyền → giữ nguyên). Không đổi bản gốc. */
export function cutCollectedMoney<T extends object>(row: T, canSee: boolean): MoneyCut<T> {
  if (canSee) return row;
  const copy = { ...row } as Record<string, unknown>;
  for (const key of COLLECTED_MONEY_KEYS) delete copy[key];
  return copy as MoneyCut<T>;
}

/**
 * Tab Hợp đồng & Thanh toán của hồ sơ khách (loadCustomerFinance): ngoài Đã thu / Còn phải thu còn các trường lộ ra số đã thu — trạng thái
 * thanh toán, số ngày quá hạn, thu thừa, các chặng thu (số tiền từng lần thu). Không có quyền → bỏ cả các khoá này.
 */
export const FINANCE_COLLECTION_KEYS = [...COLLECTED_MONEY_KEYS, "daysOverdue", "paymentStatus", "overReceived", "legs"] as const;
export type FinanceCollectionKey = (typeof FINANCE_COLLECTION_KEYS)[number];

export type CollectionCut<T> = Omit<T, FinanceCollectionKey> & Partial<Pick<T, Extract<keyof T, FinanceCollectionKey>>>;

/** Bỏ các khoá thu tiền (FINANCE_COLLECTION_KEYS) khi không có quyền (có quyền → giữ nguyên). */
export function cutCollectionDetail<T extends object>(row: T, canSee: boolean): CollectionCut<T> {
  if (canSee) return row;
  const copy = { ...row } as Record<string, unknown>;
  for (const key of FINANCE_COLLECTION_KEYS) delete copy[key];
  return copy as CollectionCut<T>;
}

// ---------- Hợp đồng ----------

export interface ContractFact {
  id: string;
  /** "CONTRACT" | "ANNEX". */
  kind: string;
  status: string;
  valueExVat: number;
  /** YYYY-MM-DD hoặc null (chưa ký). */
  signedDate: string | null;
  /** ISO. */
  createdAt: string;
}

/** Giá trị HĐ = tổng valueExVat của HĐ + phụ lục, bỏ HĐ Hủy. */
export function contractValueOf(contracts: readonly Pick<ContractFact, "status" | "valueExVat">[]): number {
  return contracts.reduce((sum, c) => (c.status === CANCELLED_CONTRACT_STATUS ? sum : sum + c.valueExVat), 0);
}

/** HĐ chính mới nhất: ngày ký mới nhất (chưa ký xếp sau), cùng ngày ký → ngày tạo mới nhất, rồi id để thứ tự cố định. */
export function latestMainContract<T extends Pick<ContractFact, "id" | "kind" | "signedDate" | "createdAt">>(contracts: readonly T[]): T | null {
  let best: T | null = null;
  for (const c of contracts) {
    if (c.kind !== "CONTRACT") continue;
    if (!best || compareContracts(c, best) > 0) best = c;
  }
  return best;
}

function compareContracts(a: Pick<ContractFact, "id" | "signedDate" | "createdAt">, b: Pick<ContractFact, "id" | "signedDate" | "createdAt">): number {
  if (a.signedDate !== b.signedDate) {
    if (a.signedDate === null) return -1;
    if (b.signedDate === null) return 1;
    return a.signedDate < b.signedDate ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Status HĐ của dự án (1 trong 8 Contract Status) — null khi chưa có HĐ chính. */
export function projectContractStatus(contracts: readonly ContractFact[]): string | null {
  return latestMainContract(contracts)?.status ?? null;
}

/** Mã Contract Status (REVIEW, SIGNED, CANCELLED…) cho API — giá trị lạ → null. */
export function contractStatusCode(status: string | null): string | null {
  if (!status) return null;
  return (CONTRACT_STATUS_CODE as Record<string, string>)[status] ?? null;
}

// ---------- Overview ----------

export interface OverviewMoney {
  /** Giá trị HĐ (chưa VAT, bỏ HĐ Hủy). */
  contractValue: number;
  /** Đã thu (Đã về OGS — như công nợ Finance). */
  received: number;
  /** Còn phải thu (gồm VAT − Đã thu). */
  outstanding: number;
  /** Ngân sách = SpaceProject.approvedBudget (null = chưa có). Ở số tổng: tổng các dự án có ngân sách, không dự án nào có → null. */
  budget: number | null;
}

export interface OverviewProjectInput {
  id: string;
  code: string | null;
  name: string;
  spaceId: string;
  /** Người xem mở được trang dự án (luật xem dự án hiện có). */
  canOpen: boolean;
  approvedBudget: number | null;
  contracts: readonly ContractFact[];
  received: number;
  outstanding: number;
}

export interface OverviewBrandInput {
  id: string;
  name: string;
  archived: boolean;
  industry: string | null;
  channels: readonly string[];
  /** Id dự án (của khách) có việc gắn nhãn này. */
  projectIds: readonly string[];
}

export interface OverviewProjectRef {
  id: string;
  code: string | null;
  name: string;
  spaceId: string;
  canOpen: boolean;
}

export interface OverviewProjectRow extends OverviewProjectRef, OverviewMoney {
  /** Status HĐ (chữ tiếng Việt lưu trong DB — 1 trong 8 Contract Status) hoặc null. */
  contractStatus: string | null;
}

export interface OverviewBrandRow {
  id: string;
  customerName: string;
  name: string;
  industry: string | null;
  channels: string[];
  projects: OverviewProjectRef[];
}

export interface CustomerOverviewFull {
  customer: { id: string; code: string | null; name: string; spaceId: string };
  canSeeMoney: boolean;
  totals: OverviewMoney & { brandCount: number; projectCount: number };
  brands: OverviewBrandRow[];
  projects: OverviewProjectRow[];
}

/** DTO đã cắt theo quyền — người không có money.collected.view không có khoá received / outstanding / budget ở số tổng và từng dự án. */
export interface CustomerOverview extends Omit<CustomerOverviewFull, "totals" | "projects"> {
  totals: MoneyCut<CustomerOverviewFull["totals"]>;
  projects: MoneyCut<OverviewProjectRow>[];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi");

/** Ghép số tổng + 2 bảng của Overview rồi cắt số tiền theo quyền. Nhãn đã lưu trữ bị bỏ. */
export function buildCustomerOverview(input: {
  customer: CustomerOverviewFull["customer"];
  brands: readonly OverviewBrandInput[];
  projects: readonly OverviewProjectInput[];
  canSeeMoney: boolean;
}): CustomerOverview {
  const projects: OverviewProjectRow[] = [...input.projects]
    .sort((a, b) => (a.code ?? "").localeCompare(b.code ?? "") || byName(a, b))
    .map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      spaceId: p.spaceId,
      canOpen: p.canOpen,
      contractStatus: projectContractStatus(p.contracts),
      contractValue: contractValueOf(p.contracts),
      received: p.received,
      outstanding: p.outstanding,
      budget: p.approvedBudget,
    }));
  const refs = new Map(projects.map((p) => [p.id, { id: p.id, code: p.code, name: p.name, spaceId: p.spaceId, canOpen: p.canOpen }]));
  const brands: OverviewBrandRow[] = input.brands
    .filter((b) => !b.archived)
    .sort(byName)
    .map((b) => ({
      id: b.id,
      customerName: input.customer.name,
      name: b.name,
      industry: b.industry,
      channels: [...b.channels],
      projects: [...new Set(b.projectIds)].flatMap((id) => refs.get(id) ?? []),
    }));
  const budgets = projects.flatMap((p) => (p.budget == null ? [] : [p.budget]));
  const totals = {
    contractValue: projects.reduce((s, p) => s + p.contractValue, 0),
    received: projects.reduce((s, p) => s + p.received, 0),
    outstanding: projects.reduce((s, p) => s + p.outstanding, 0),
    budget: budgets.length > 0 ? budgets.reduce((s, b) => s + b, 0) : null,
    brandCount: brands.length,
    projectCount: projects.length,
  };
  const see = input.canSeeMoney;
  return {
    customer: input.customer,
    canSeeMoney: see,
    totals: cutCollectedMoney(totals, see),
    brands,
    projects: projects.map((p) => cutCollectedMoney(p, see)),
  };
}

// ---------- API (snake_case) ----------

const projectRefDto = (p: OverviewProjectRef) => ({ id: p.id, code: p.code, name: p.name });

/** GET /api/v1/clients/:id/overview — snake_case; khoá tiền đã thu chỉ có khi DTO còn khoá đó (đã cắt ở buildCustomerOverview). */
export function customerOverviewDto(o: CustomerOverview): Record<string, unknown> {
  const money = (m: Partial<Pick<OverviewMoney, CollectedMoneyKey>>) => ({
    ...("received" in m ? { received: m.received } : {}),
    ...("outstanding" in m ? { outstanding: m.outstanding } : {}),
    ...("budget" in m ? { budget: m.budget } : {}),
  });
  return {
    client: { id: o.customer.id, code: o.customer.code, name: o.customer.name },
    totals: {
      contract_value: o.totals.contractValue,
      ...money(o.totals),
      brand_count: o.totals.brandCount,
      project_count: o.totals.projectCount,
    },
    brands: o.brands.map((b) => ({
      id: b.id,
      client_name: b.customerName,
      name: b.name,
      industry: b.industry,
      channels: b.channels,
      projects: b.projects.map(projectRefDto),
    })),
    projects: o.projects.map((p) => ({
      ...projectRefDto(p),
      contract_status: p.contractStatus,
      contract_status_code: contractStatusCode(p.contractStatus),
      contract_value: p.contractValue,
      ...money(p),
    })),
  };
}
