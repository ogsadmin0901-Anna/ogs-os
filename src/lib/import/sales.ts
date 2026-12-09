// Bộ nhập nguồn SALES (OGS-70): sheet "Khách hàng" → khách CRM, sheet "Deal" → deal (work item loại Deal) của space CRM.
// planSales THUẦN (test: sales.test.ts) — quyết định từng dòng: nhập / đã có từ lô trước / bị loại (lý do) / chờ OGS duyệt.
// importSales ghi các dòng "nhập" trong transaction của nguồn, rồi đẩy bộ đếm CUS / DEAL lên số lớn nhất đã nhập.
// Tái dùng luật có sẵn: đọc số tiền / ngày (crm/deal-import.ts), chuẩn hoá SĐT (crm/customer-excel.ts), chặn trùng tên khách
// (crm/customer-name.ts), số của mã CUS (crm/codes.ts), Pipeline Stage → Deal Status / lý do mất (crm/deal-model.ts).

import { CUSTOMER_CODE_KEY } from "@/lib/crm/codes";
import { normalizePhone } from "@/lib/crm/customer-excel";
import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { parseDealDate, parseMoneyCell } from "@/lib/crm/deal-import";
import { DEAL_CODE_KEY, stageKey } from "@/lib/crm/deal-model";
import { roundMoney } from "@/lib/sales/money";
import {
  CODE_RULES,
  SALES_CUSTOMER_SHEET,
  SALES_DEAL_SHEET,
  SALES_PENDING_REVIEW_VALUES,
  SALES_STAGE_VALUES,
  type SalesCustomerField,
  type SalesDealField,
} from "@/lib/import/mapping";
import {
  duplicatesIn,
  lookupValue,
  moneyByMonth,
  monthOf,
  otherRows,
  reportRows,
  sheetStats,
  valueKey,
  type PlannedRow,
  type SheetRow,
  type SourceRunInput,
} from "@/lib/import/import-model";
import type { CrmSpaceRef, ImportTx, NewRecord, SalesContext, StagePhase } from "@/lib/import/store";
import type { RowIssue, SourceResult } from "@/lib/import/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PlannedCustomer {
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  address: string | null;
  province: string | null;
  ownerId: string | null;
}

export interface PlannedDeal {
  code: string;
  title: string;
  customerCode: string;
  /** id khách đã có trong OS; null = khách nhập cùng lô (tra sau khi ghi). */
  customerId: string | null;
  value: number | null;
  leadDate: string;
  stageId: string;
  phase: StagePhase;
  lossReason: string | null;
  ownerId: string | null;
  note: string | null;
}

export interface SalesPlan {
  customers: PlannedRow<PlannedCustomer>[];
  deals: PlannedRow<PlannedDeal>[];
  /** Mọi dòng deal đọc được số tiền (cho bảng tổng tiền theo tháng). */
  dealMoney: { month: string; value: number; outcome: PlannedRow<unknown>["outcome"] }[];
}

/** Ghép "Người phụ trách": username → email → tên (chỉ khi tên khớp đúng 1 người). */
export function findMember(raw: string, members: SalesContext["members"]): string | null {
  const k = raw.trim().toLowerCase();
  if (!k) return null;
  const byUser = members.find((m) => m.username.toLowerCase() === k || (m.email ?? "").toLowerCase() === k);
  if (byUser) return byUser.id;
  const byName = members.filter((m) => valueKey(m.name) === valueKey(raw));
  return byName.length === 1 ? byName[0].id : null;
}

const codeIssue = (rule: { example: string }, code: string, label: string): RowIssue => ({
  kind: "NONSTANDARD",
  reason: `Mã ${label} “${code}” lệch chuẩn (đúng dạng: ${rule.example}) — không tự sửa`,
});

function finish<D>(row: PlannedRow<D>, data: D): PlannedRow<D> {
  if (row.outcome !== "IMPORT") return row;
  if (row.issues.length) return { ...row, outcome: "REJECTED", data: null };
  return { ...row, data };
}

export interface SalesPlanInput {
  customers: SheetRow<SalesCustomerField>[];
  deals: SheetRow<SalesDealField>[];
  ctx: SalesContext;
  /** Mã đã nhập ở lô chưa hoàn tác (sourceKey → id bản ghi). */
  importedCustomers: ReadonlyMap<string, string>;
  importedDeals: ReadonlyMap<string, string>;
}

export function planSales(input: SalesPlanInput): SalesPlan {
  const { ctx } = input;
  const osCustomerByCode = new Map(ctx.customers.filter((c) => c.code).map((c) => [c.code as string, c]));
  const osCustomerByName = new Map<string, { code: string | null; name: string }>();
  for (const c of ctx.customers) {
    const k = normalizeCustomerName(c.name);
    if (k && !osCustomerByName.has(k)) osCustomerByName.set(k, c);
  }

  // ----- Khách hàng -----
  const cRows = input.customers;
  const dupCode = duplicatesIn(cRows, (r) => r.get("code"), (r) => r.rowNumber);
  const dupName = duplicatesIn(cRows, (r) => normalizeCustomerName(r.get("name")), (r) => r.rowNumber);
  const customers = cRows.map((r): PlannedRow<PlannedCustomer> => {
    const code = r.get("code");
    const name = r.get("name");
    const base: PlannedRow<PlannedCustomer> = { rowNumber: r.rowNumber, code: code || null, name: name || null, outcome: "IMPORT", issues: [], data: null };
    if (code && input.importedCustomers.has(code)) return { ...base, outcome: "ALREADY" };
    const issues = base.issues;
    if (!code) issues.push({ kind: "INVALID", reason: "Thiếu mã khách" });
    else {
      if (!CODE_RULES.CUSTOMER.pattern.test(code)) issues.push(codeIssue(CODE_RULES.CUSTOMER, code, "khách"));
      if (dupCode.has(code)) issues.push({ kind: "DUPLICATE", reason: `Mã ${code} trùng trong file (${otherRows(dupCode.get(code)!, r.rowNumber)})` });
      const os = osCustomerByCode.get(code);
      if (os) issues.push({ kind: "DUPLICATE", reason: `Mã ${code} đã có trong OS (khách “${os.name}”) — không ghép` });
    }
    if (!name) issues.push({ kind: "INVALID", reason: "Thiếu tên khách" });
    else {
      if (name.length > 200) issues.push({ kind: "INVALID", reason: "Tên khách tối đa 200 ký tự" });
      const key = normalizeCustomerName(name);
      if (dupName.has(key)) issues.push({ kind: "DUPLICATE", reason: `Tên “${name}” trùng trong file (${otherRows(dupName.get(key)!, r.rowNumber)})` });
      const os = osCustomerByName.get(key);
      if (os) issues.push({ kind: "DUPLICATE", reason: `Tên trùng khách đã có trong OS: ${os.code ? `${os.code} – ` : ""}${os.name}` });
    }
    const email = r.get("email");
    if (email && (!EMAIL_RE.test(email) || email.length > 200)) issues.push({ kind: "INVALID", reason: `Email “${email}” không hợp lệ` });
    const ownerRaw = r.get("owner");
    const ownerId = ownerRaw ? findMember(ownerRaw, ctx.members) : null;
    if (ownerRaw && !ownerId) issues.push({ kind: "MISSING_RELATION", reason: `Người phụ trách “${ownerRaw}” không phải thành viên space CRM` });
    const phoneRaw = r.get("phone");
    return finish(base, {
      code,
      name,
      phone: phoneRaw ? normalizePhone(phoneRaw) ?? phoneRaw.slice(0, 50) : null,
      email: email ? email.toLowerCase() : null,
      company: r.get("company").slice(0, 200) || null,
      address: r.get("address").slice(0, 2000) || null,
      province: r.get("province").slice(0, 100) || null,
      ownerId,
    });
  });
  const customerRowByCode = new Map<string, PlannedRow<PlannedCustomer>[]>();
  for (const c of customers) if (c.code) customerRowByCode.set(c.code, [...(customerRowByCode.get(c.code) ?? []), c]);

  // ----- Deal -----
  const stageByKey = new Map(ctx.stages.map((s) => [stageKey(s.name), s]));
  const osDealCodes = new Set(ctx.dealCodes);
  const pendingKeys = new Set(SALES_PENDING_REVIEW_VALUES.map(valueKey));
  const dRows = input.deals;
  const dupDeal = duplicatesIn(dRows, (r) => r.get("code"), (r) => r.rowNumber);
  const dealMoney: SalesPlan["dealMoney"] = [];
  const deals = dRows.map((r): PlannedRow<PlannedDeal> => {
    const code = r.get("code");
    const title = r.get("title");
    const base: PlannedRow<PlannedDeal> = { rowNumber: r.rowNumber, code: code || null, name: title || null, outcome: "IMPORT", issues: [], data: null };
    const issues = base.issues;
    const valueRaw = r.get("value");
    const value = valueRaw ? parseMoneyCell(valueRaw) : null;
    const leadRaw = r.get("leadDate");
    const leadDate = leadRaw ? parseDealDate(leadRaw) : null;
    const done = (row: PlannedRow<PlannedDeal>) => {
      if (value != null && Number.isFinite(value)) dealMoney.push({ month: monthOf(leadDate), value: roundMoney(value), outcome: row.outcome });
      return row;
    };

    if (code && input.importedDeals.has(code)) return done({ ...base, outcome: "ALREADY" });
    const statusRaw = r.get("status");
    if (pendingKeys.has(valueKey(statusRaw))) {
      return done({
        ...base,
        outcome: "PENDING",
        issues: [{ kind: "PENDING_REVIEW", reason: `Trạng thái ghi chung “${statusRaw}” — chờ OGS duyệt (không nhập deal, không mặc định Lost)` }],
      });
    }
    if (!code) issues.push({ kind: "INVALID", reason: "Thiếu mã deal" });
    else {
      if (!CODE_RULES.DEAL.pattern.test(code)) issues.push(codeIssue(CODE_RULES.DEAL, code, "deal"));
      if (dupDeal.has(code)) issues.push({ kind: "DUPLICATE", reason: `Mã ${code} trùng trong file (${otherRows(dupDeal.get(code)!, r.rowNumber)})` });
      if (osDealCodes.has(code)) issues.push({ kind: "DUPLICATE", reason: `Mã ${code} đã có deal trong OS — không ghép` });
    }
    if (!title) issues.push({ kind: "INVALID", reason: "Thiếu tên deal" });
    else if (title.length > 200) issues.push({ kind: "INVALID", reason: "Tên deal tối đa 200 ký tự" });

    // Khách của deal: khách nhập cùng lô, hoặc khách đã có trong OS (kể cả lô trước). Không tự tạo khách.
    const customerCode = r.get("customerCode");
    let customerId: string | null = null;
    if (!customerCode) issues.push({ kind: "MISSING_RELATION", reason: "Deal không ghi mã khách" });
    else {
      const inFile = customerRowByCode.get(customerCode) ?? [];
      const os = osCustomerByCode.get(customerCode);
      if (inFile.some((c) => c.outcome === "IMPORT")) customerId = null;
      else if (os) customerId = os.id;
      else if (inFile.length) {
        issues.push({ kind: "MISSING_RELATION", reason: `Khách ${customerCode} không nhập được (${inFile.map((c) => `dòng ${c.rowNumber}`).join(", ")} sheet ${SALES_CUSTOMER_SHEET.sheet} bị loại)` });
      } else issues.push({ kind: "MISSING_RELATION", reason: `Khách ${customerCode} không có trong file lẫn trong OS` });
    }

    if (valueRaw && (value == null || !Number.isFinite(value) || Math.abs(value) > 1e15)) issues.push({ kind: "INVALID", reason: `Giá trị “${valueRaw.slice(0, 30)}” không phải số` });
    else if (value != null && value < 0) issues.push({ kind: "INVALID", reason: "Giá trị deal không được âm" });
    if (!leadRaw) issues.push({ kind: "INVALID", reason: "Thiếu ngày nhận lead" });
    else if (!leadDate) issues.push({ kind: "INVALID", reason: `Ngày nhận lead “${leadRaw.slice(0, 30)}” không phải ngày` });

    let stage: SalesContext["stages"][number] | undefined;
    if (!statusRaw) issues.push({ kind: "INVALID", reason: "Thiếu trạng thái deal" });
    else {
      const stageName = lookupValue(SALES_STAGE_VALUES, statusRaw) ?? statusRaw;
      stage = stageByKey.get(stageKey(stageName));
      if (!stage) issues.push({ kind: "INVALID", reason: `Trạng thái “${statusRaw}” không khớp Pipeline Stage nào của space` });
    }
    const lossReason = r.get("lossReason").slice(0, 1000) || null;
    if (stage?.phase === "LOST" && !lossReason) issues.push({ kind: "INVALID", reason: `Deal ở “${stage.name}” cần lý do mất (cột “Lý do mất”)` });

    const ownerRaw = r.get("owner");
    const ownerId = ownerRaw ? findMember(ownerRaw, ctx.members) : null;
    if (ownerRaw && !ownerId) issues.push({ kind: "MISSING_RELATION", reason: `Người phụ trách “${ownerRaw}” không phải thành viên space CRM` });

    return done(finish(base, {
      code,
      title,
      customerCode,
      customerId,
      value: value == null ? null : roundMoney(value),
      leadDate: leadDate ?? "",
      stageId: stage?.id ?? "",
      phase: stage?.phase ?? "LEAD",
      lossReason: stage?.phase === "LOST" ? lossReason : null,
      ownerId,
      note: r.get("note").slice(0, 20_000) || null,
    }));
  });

  return { customers, deals, dealMoney };
}

/** Số lớn nhất trong các mã "CUS012" / "DEAL007" (mã đúng chuẩn); không có → 0. */
export function maxCodeNumber(codes: readonly string[], key: typeof CUSTOMER_CODE_KEY | typeof DEAL_CODE_KEY): number {
  let max = 0;
  for (const c of codes) {
    const n = c.startsWith(key) && /^\d+$/.test(c.slice(key.length)) ? Number(c.slice(key.length)) : null;
    if (n != null && Number.isSafeInteger(n) && n > max) max = n;
  }
  return max;
}

/** Ghi nguồn SALES trong transaction `tx`. Ném lỗi → engine huỷ transaction (không còn gì của nguồn này). */
export async function importSales(tx: ImportTx, space: CrmSpaceRef, input: SourceRunInput): Promise<SourceResult> {
  const cSheet = SALES_CUSTOMER_SHEET.sheet;
  const dSheet = SALES_DEAL_SHEET.sheet;
  const [ctx, importedCustomers, importedDeals] = await Promise.all([
    tx.salesContext(space),
    tx.activeKeys("SALES", cSheet, "CUSTOMER"),
    tx.activeKeys("SALES", dSheet, "DEAL"),
  ]);
  const plan = planSales({
    customers: (input.tables.get(cSheet) ?? []) as SheetRow<SalesCustomerField>[],
    deals: (input.tables.get(dSheet) ?? []) as SheetRow<SalesDealField>[],
    ctx,
    importedCustomers,
    importedDeals,
  });

  const records: NewRecord[] = [];
  const newCustomerId = new Map<string, string>();
  for (const row of plan.customers) {
    if (row.outcome !== "IMPORT" || !row.data) continue;
    const id = await tx.createCustomer({ spaceId: space.spaceId, ...row.data });
    newCustomerId.set(row.data.code, id);
    records.push({ source: "SALES", sheet: cSheet, sourceKey: row.data.code, entityType: "CUSTOMER", entityId: id });
  }
  const dealIds: string[] = [];
  for (const row of plan.deals) {
    if (row.outcome !== "IMPORT" || !row.data) continue;
    const d = row.data;
    const customerId = d.customerId ?? newCustomerId.get(d.customerCode);
    if (!customerId) throw new Error(`Không tìm thấy khách ${d.customerCode} vừa nhập cho deal ${d.code}`);
    const id = await tx.createDeal({
      spaceId: space.spaceId,
      dealTypeId: space.dealTypeId,
      code: d.code,
      title: d.title,
      description: d.note,
      customerId,
      value: d.value,
      leadDate: d.leadDate,
      stageId: d.stageId,
      phase: d.phase,
      lossReason: d.lossReason,
      ownerId: d.ownerId,
    });
    dealIds.push(id);
    records.push({ source: "SALES", sheet: dSheet, sourceKey: d.code, entityType: "DEAL", entityId: id });
  }
  await tx.addRecords(input.batchId, records);

  // Bộ đếm mã chạy tiếp từ số lớn nhất đã nhập thành công (spec mục 6). Hoàn tác không kéo lùi.
  const maxCus = maxCodeNumber([...newCustomerId.keys()], "CUS");
  if (maxCus > 0) await tx.raiseCounter(space.spaceId, "CUS", maxCus);
  const maxDeal = maxCodeNumber(plan.deals.filter((d) => d.outcome === "IMPORT").map((d) => d.data!.code), "DEAL");
  if (maxDeal > 0) await tx.raiseCounter(space.spaceId, "DEAL", maxDeal);
  await tx.sealRecords(input.batchId, "SALES");

  const stored = dealIds.length ? await tx.dealValues(dealIds) : [];
  return {
    source: "SALES",
    status: "DONE",
    sheets: [sheetStats("SALES", cSheet, plan.customers), sheetStats("SALES", dSheet, plan.deals)],
    money: moneyByMonth(plan.dealMoney, stored.map((s) => ({ month: monthOf(s.leadDate), value: s.value ?? 0 }))),
    rows: [...reportRows("SALES", cSheet, plan.customers), ...reportRows("SALES", dSheet, plan.deals)],
    created: { CUSTOMER: newCustomerId.size, DEAL: dealIds.length },
    error: null,
  };
}
