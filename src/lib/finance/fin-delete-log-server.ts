import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isCeoCaller, type AuthzSession } from "@/lib/authz";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { MATCH_SOURCE } from "@/lib/finance/bank-sheet06-model";
import { FIN_MSG } from "@/lib/finance/finance-model";
import {
  approvalFields,
  bankFields,
  bankSummary,
  contractFields,
  contractSummary,
  expenseFields,
  expenseSummary,
  FIN_DELETE_ACTION,
  FIN_DELETE_ENTITY,
  FIN_DELETE_PAGE_SIZE,
  finDeleteLogWhere,
  invoiceFields,
  invoiceSummary,
  kindOfEntity,
  legFields,
  legSummary,
  makeSnapshot,
  matchFields,
  matchSummary,
  pageCountOf,
  parseSnapshot,
  paymentFields,
  paymentSummary,
  vendorFields,
  vendorSummary,
  type FinDeleteKind,
  type FinDeleteLogFilters,
  type FinDeleteSnapshot,
  type SnapCascade,
} from "@/lib/finance/fin-delete-log-model";

// OGS-438 — đọc nội dung cũ + ghi nhật ký xoá chứng từ Tài chính (luật: fin-delete-log-model.ts). Server-only, KHÔNG "use server".
// Các action xoá (finance-invoices / expenses / bank / vendors / contracts) gọi *Snapshot(tx, id) SAU các bước kiểm chặn (hoặc trước bước xoá
// kéo theo đầu tiên, khi bước đó nằm trước 1 bước kiểm) rồi writeFinDeleteLog(tx, …) ngay trước lệnh xoá — cùng $transaction: xoá bị chặn /
// lỗi → quay lui, không còn dòng nhật ký; ghi nhật ký lỗi → không xoá.
// Cổng xem: canViewFinDeleteLog — CEO V6.3 người thật (isCeoCaller + cột v63_role, như trang Đã xoá). Agent / MCP / bot không qua được.

type Tx = Prisma.TransactionClient;

const person = { select: { name: true } } as const;
const legRef = (legId: string) => `leg:${legId}`;
const expRef = (expenseId: string) => `exp:${expenseId}`;

// ---------- Đọc nội dung cũ ----------

const matchSelect = {
  code: true,
  docType: true,
  docCode: true,
  amount: true,
  source: true,
  note: true,
  createdAt: true,
  createdBy: person,
  bankTransaction: { select: { code: true } },
} as const;

type MatchRow = Prisma.FinBankMatchGetPayload<{ select: typeof matchSelect }>;

function matchCascade(m: MatchRow, effect: SnapCascade["effect"] = "deleted"): SnapCascade {
  return {
    kind: "bank_match",
    code: m.code,
    effect,
    fields: matchFields({ ...m, bankCode: m.bankTransaction?.code ?? null }),
  };
}

const paymentSelect = {
  id: true,
  amount: true,
  paidDate: true,
  note: true,
  createdAt: true,
  deletedAt: true,
  createdBy: person,
  deletedBy: person,
  bankTxn: { select: { code: true } },
  bankMatch: { select: { code: true } },
  expense: { select: { code: true } },
} as const;

type PaymentRow = Prisma.FinExpensePaymentGetPayload<{ select: typeof paymentSelect }>;

const paymentFacts = (p: PaymentRow) => ({
  ...p,
  expenseCode: p.expense?.code ?? null,
  bankCode: p.bankTxn?.code ?? null,
  matchCode: p.bankMatch?.code ?? null,
});

const legSelect = {
  route: true,
  amount: true,
  date: true,
  docUrl: true,
  note: true,
  createdAt: true,
  createdBy: person,
  bankTransaction: { select: { code: true } },
  invoice: { select: { code: true, customer: { select: { name: true } } } },
} as const;

type LegRow = Prisma.FinInvoiceLegGetPayload<{ select: typeof legSelect }>;

const legFacts = (l: LegRow) => ({
  ...l,
  invoiceCode: l.invoice?.code ?? null,
  customerName: l.invoice?.customer?.name ?? null,
  bankCode: l.bankTransaction?.code ?? null,
});

const projectRef = { select: { name: true, projectCode: true } } as const;
const projectOf = (p: { name: string; projectCode: string | null } | null) => (p ? { name: p.name, code: p.projectCode } : null);

function must<T>(row: T | null): T {
  if (!row) throw new ActionError(FIN_MSG.notFound);
  return row;
}

export async function invoiceSnapshot(tx: Tx, id: string): Promise<FinDeleteSnapshot> {
  const inv = must(
    await tx.finInvoice.findUnique({
      where: { id },
      select: {
        code: true,
        invoiceNo: true,
        revenueType: true,
        paymentMethod: true,
        installment: true,
        servicePeriod: true,
        issueDate: true,
        dueDate: true,
        revenueRecognitionDate: true,
        amountExVat: true,
        vatRate: true,
        docUrl: true,
        note: true,
        dataSource: true,
        sourceContractCode: true,
        createdAt: true,
        createdBy: person,
        customer: { select: { name: true, code: true } },
        contract: { select: { code: true, title: true } },
        project: projectRef,
      },
    }),
  );
  const facts = { ...inv, project: projectOf(inv.project) };
  return makeSnapshot({ kind: "invoice", code: inv.code, summary: invoiceSummary(facts), fields: invoiceFields(facts) });
}

/** Chặng thu (lần thu) + dòng khớp đi theo nó (removeLegacyMatch xoá theo). */
export async function invoiceLegSnapshot(tx: Tx, id: string): Promise<FinDeleteSnapshot> {
  const [leg, matches] = await Promise.all([
    tx.finInvoiceLeg.findUnique({ where: { id }, select: legSelect }),
    tx.finBankMatch.findMany({ where: { legacyRef: legRef(id) }, select: matchSelect }),
  ]);
  const facts = legFacts(must(leg));
  return makeSnapshot({ kind: "invoice_leg", code: facts.invoiceCode, summary: legSummary(facts), fields: legFields(facts), cascade: matches.map((m) => matchCascade(m)) });
}

/** Khoản chi + lịch sử duyệt + mọi đợt chi (cả đợt đã xoá mềm) + dòng khớp "OS (cũ)" xoá theo. */
export async function expenseSnapshot(tx: Tx, id: string): Promise<FinDeleteSnapshot> {
  const [e, approvals, payments, matches] = await Promise.all([
    tx.finExpense.findUnique({
      where: { id },
      select: {
        code: true,
        date: true,
        description: true,
        amountExVat: true,
        vatRate: true,
        pitRate: true,
        pitAmount: true,
        pitWithheld: true,
        fxFeePct: true,
        fxFeeAmount: true,
        dueDate: true,
        docUrl: true,
        approvalStatus: true,
        approvedAt: true,
        rejectReason: true,
        accountOverride: true,
        excludeFromPnl: true,
        foApprovalStatus: true,
        dataSource: true,
        createdAt: true,
        createdBy: person,
        approvedBy: person,
        vendor: { select: { name: true, code: true } },
        costCenter: { select: { name: true, code: true } },
        contract: { select: { title: true, code: true } },
        project: projectRef,
        category: { select: { name: true, code: true } },
        subCategory: { select: { name: true, accountCode: true } },
        bankTransaction: { select: { code: true } },
      },
    }),
    tx.finExpenseApprovalLog.findMany({ where: { expenseId: id }, orderBy: { at: "asc" }, select: { at: true, action: true, note: true, byUser: person } }),
    tx.finExpensePayment.findMany({ where: { expenseId: id }, orderBy: [{ paidDate: "asc" }, { createdAt: "asc" }], select: paymentSelect }),
    tx.finBankMatch.findMany({ where: { legacyRef: expRef(id) }, select: matchSelect }),
  ]);
  const row = must(e);
  const facts = {
    ...row,
    contract: row.contract ? { name: row.contract.title, code: row.contract.code } : null,
    project: projectOf(row.project),
    bankCode: row.bankTransaction?.code ?? null,
  };
  return makeSnapshot({
    kind: "expense",
    code: row.code,
    summary: expenseSummary(facts),
    fields: expenseFields(facts),
    lists: [
      { key: "approvals", rows: approvals.map((a) => approvalFields({ ...a, by: a.byUser })) },
      { key: "payments", rows: payments.map((p) => paymentFields(paymentFacts(p))) },
    ],
    cascade: matches.map((m) => matchCascade(m)),
  });
}

/** Phần gỡ / xoá theo khi 1 dòng khớp có legacyRef bị xoá (unlinkLegacy): chặng tự tạo bị xoá, chặng / khoản chi "OS (cũ)" bị gỡ BNK. */
async function legacyCascade(tx: Tx, legacyRef: string, source: string | undefined): Promise<SnapCascade[]> {
  const [kind, id] = legacyRef.split(":");
  if (kind === "leg" && id) {
    const leg = await tx.finInvoiceLeg.findUnique({ where: { id }, select: { ...legSelect, bankTransactionId: true } });
    if (!leg) return [];
    const autoLeg = source !== undefined && source !== MATCH_SOURCE.LEGACY;
    if (!autoLeg && !leg.bankTransactionId) return [];
    return [{ kind: "invoice_leg", code: null, effect: autoLeg ? "deleted" : "unlinked", fields: legFields(legFacts(leg)) }];
  }
  if (kind === "exp" && id) {
    const e = await tx.finExpense.findUnique({ where: { id }, select: { code: true, bankTransactionId: true, bankTransaction: { select: { code: true } } } });
    if (!e?.bankTransactionId) return [];
    return [{ kind: "expense", code: e.code, effect: "unlinked", fields: [{ k: "code", v: e.code }, ...(e.bankTransaction ? [{ k: "bankTxn", v: e.bankTransaction.code }] : [])] }];
  }
  return [];
}

/** Đợt chi (xoá mềm) + dòng khớp đi kèm bị xoá theo (removeMatch) + liên kết cũ bị gỡ. Không có / đã xoá → null (action tự báo lỗi). */
export async function expensePaymentSnapshot(tx: Tx, id: string, opts: { removeMatch: boolean }): Promise<FinDeleteSnapshot | null> {
  const p = await tx.finExpensePayment.findUnique({
    where: { id },
    select: { ...paymentSelect, bankMatch: { select: { ...matchSelect, legacyRef: true } } },
  });
  if (!p || p.deletedAt) return null;
  const facts = paymentFacts(p);
  const cascade: SnapCascade[] = [];
  if (opts.removeMatch && p.bankMatch) {
    cascade.push(matchCascade(p.bankMatch));
    if (p.bankMatch.legacyRef) cascade.push(...(await legacyCascade(tx, p.bankMatch.legacyRef, undefined)));
  }
  return makeSnapshot({ kind: "expense_payment", code: facts.expenseCode, summary: paymentSummary(facts), fields: paymentFields(facts), cascade });
}

/** Giao dịch NH + các đợt chi đã xoá mềm đang trỏ tới nó (mất liên kết khi xoá — khoá ngoại SetNull). */
export async function bankTxnSnapshot(tx: Tx, id: string): Promise<FinDeleteSnapshot> {
  const [b, softPayments] = await Promise.all([
    tx.finBankTransaction.findUnique({
      where: { id },
      select: {
        code: true,
        date: true,
        direction: true,
        amount: true,
        account: true,
        counterparty: true,
        counterBank: true,
        counterAccount: true,
        content: true,
        reference: true,
        txnTime: true,
        fee: true,
        feeVat: true,
        statementBalance: true,
        cashflowCategory: true,
        reviewFlag: true,
        note: true,
        sourceFile: true,
        createdAt: true,
        createdBy: person,
      },
    }),
    tx.finExpensePayment.findMany({ where: { bankTxnId: id, deletedAt: { not: null } }, select: paymentSelect }),
  ]);
  const row = must(b);
  return makeSnapshot({
    kind: "bank_txn",
    code: row.code,
    summary: bankSummary(row),
    fields: bankFields(row),
    cascade: softPayments.map((p) => ({ kind: "expense_payment", code: p.expense?.code ?? null, effect: "unlinked", fields: paymentFields(paymentFacts(p)) })),
  });
}

/** Dòng khớp Đối soát + đợt chi bị xoá mềm theo + chặng thu tự tạo bị xoá / liên kết cũ bị gỡ. */
export async function bankMatchSnapshot(tx: Tx, id: string): Promise<FinDeleteSnapshot> {
  const m = must(
    await tx.finBankMatch.findUnique({
      where: { id },
      select: { ...matchSelect, legacyRef: true, expensePayment: { select: paymentSelect } },
    }),
  );
  const cascade: SnapCascade[] = [];
  const pay = m.expensePayment;
  if (pay && !pay.deletedAt) cascade.push({ kind: "expense_payment", code: pay.expense?.code ?? null, effect: "soft_deleted", fields: paymentFields(paymentFacts(pay)) });
  if (m.legacyRef) cascade.push(...(await legacyCascade(tx, m.legacyRef, m.source)));
  const facts = { ...m, bankCode: m.bankTransaction?.code ?? null };
  return makeSnapshot({ kind: "bank_match", code: m.code, summary: matchSummary(facts), fields: matchFields(facts), cascade });
}

export async function vendorSnapshot(tx: Tx, id: string): Promise<FinDeleteSnapshot> {
  const v = must(
    await tx.finVendor.findUnique({
      where: { id },
      select: { code: true, name: true, taxCode: true, contactName: true, phone: true, email: true, note: true, active: true, createdAt: true, createdBy: person },
    }),
  );
  return makeSnapshot({ kind: "vendor", code: v.code, summary: vendorSummary(v), fields: vendorFields(v) });
}

/** Hợp đồng / phụ lục cũ (cùng 1 hàm xoá). Còn phụ lục thì bị chặn trước, nên không có phụ lục xoá theo (G4). */
export async function contractSnapshot(tx: Tx, id: string): Promise<FinDeleteSnapshot> {
  const c = must(
    await tx.finContract.findUnique({
      where: { id },
      select: {
        code: true,
        kind: true,
        title: true,
        status: true,
        billingFrequency: true,
        revenueRecognition: true,
        signedDate: true,
        startDate: true,
        endDate: true,
        valueExVat: true,
        vatRate: true,
        collectionRoute: true,
        docUrl: true,
        signedFileUrl: true,
        signedAt: true,
        note: true,
        createdAt: true,
        createdBy: person,
        owner: person,
        parentContract: { select: { code: true } },
        project: projectRef,
        costCenter: { select: { name: true, code: true } },
        partnerVendor: { select: { name: true, code: true } },
      },
    }),
  );
  const facts = { ...c, parentCode: c.parentContract?.code ?? null, project: projectOf(c.project) };
  return makeSnapshot({ kind: "contract", code: c.code, summary: contractSummary(facts), fields: contractFields(facts) });
}

// ---------- Ghi ----------

/**
 * Ghi 1 dòng nhật ký xoá trong giao dịch `tx` (gọi ngay trước lệnh xoá, sau mọi bước kiểm chặn). Lưu kèm tên + tên đăng nhập người xoá lúc
 * ghi. KHÔNG đi qua writeAuditLog (hàm đó bỏ mọi trường tiền / lương — nhật ký này cần đủ số để nhập lại).
 */
export async function writeFinDeleteLog(tx: Tx, actorId: string, entityId: string, snapshot: FinDeleteSnapshot): Promise<void> {
  const actor = await tx.user.findUnique({ where: { id: actorId }, select: { name: true, username: true } });
  const before: FinDeleteSnapshot = { ...snapshot, actor: actor ? { name: actor.name, username: actor.username } : null };
  await tx.auditLog.create({
    data: {
      actorId,
      action: FIN_DELETE_ACTION,
      entityType: FIN_DELETE_ENTITY[snapshot.kind],
      entityId: entityId.slice(0, 30),
      before: before as unknown as Prisma.InputJsonValue,
    },
  });
}

// ---------- Cổng xem + đọc danh sách (màn CEO) ----------

export const FIN_DELETE_LOG_DENIED = "Chỉ CEO xem được Nhật ký xoá";

/** CEO V6.3 người thật (để hiện nút / mở trang — action đọc vẫn kiểm lại). */
export async function canViewFinDeleteLog(session: AuthzSession): Promise<boolean> {
  if (!isCeoCaller(session)) return false;
  return isSystemCeoUser(session.user.id);
}

export async function assertFinDeleteLogAccess(session: AuthzSession): Promise<void> {
  if (!(await canViewFinDeleteLog(session))) throw new ActionError(FIN_DELETE_LOG_DENIED);
}

export interface FinDeleteLogRow {
  id: string;
  /** ISO. */
  at: string;
  actorId: string | null;
  /** Tên hiện tại → tên đã lưu lúc xoá → tên đăng nhập đã lưu → mã người dùng. */
  actorName: string | null;
  kind: FinDeleteKind | null;
  entityId: string;
  code: string | null;
  summary: string;
  snapshot: FinDeleteSnapshot | null;
}

export interface FinDeleteLogPage {
  rows: FinDeleteLogRow[];
  total: number;
  page: number;
  pageCount: number;
  /** Lựa chọn ô "Người xoá": mọi người đã từng xoá. */
  actors: { value: string; label: string }[];
}

const savedActorName = (s: FinDeleteSnapshot | null) => s?.actor?.name ?? s?.actor?.username ?? null;

/** Đọc 1 trang nhật ký xoá (mới nhất trước). Tự kiểm quyền CEO trước khi đọc. */
export async function loadFinDeleteLog(session: AuthzSession, filters: FinDeleteLogFilters): Promise<FinDeleteLogPage> {
  await assertFinDeleteLogAccess(session);
  const where = finDeleteLogWhere(filters);
  const [total, actorGroups] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.groupBy({ by: ["actorId"], where: { action: FIN_DELETE_ACTION } }),
  ]);
  const pageCount = pageCountOf(total);
  const page = Math.min(filters.page, pageCount);
  const found = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * FIN_DELETE_PAGE_SIZE,
    take: FIN_DELETE_PAGE_SIZE,
    select: { id: true, actorId: true, entityType: true, entityId: true, before: true, createdAt: true },
  });
  const actorIds = [...new Set(actorGroups.map((g) => g.actorId).filter((v): v is string => !!v))];
  const users = actorIds.length ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : [];
  const userName = new Map(users.map((u) => [u.id, u.name]));
  // Người xoá đã bị xoá tài khoản: lấy tên đã lưu trong 1 dòng nhật ký của họ.
  const missing = actorIds.filter((id) => !userName.has(id));
  const saved = await Promise.all(
    missing.map(async (id) => {
      const r = await db.auditLog.findFirst({ where: { action: FIN_DELETE_ACTION, actorId: id }, orderBy: { createdAt: "desc" }, select: { before: true } });
      return [id, savedActorName(parseSnapshot(r?.before))] as const;
    }),
  );
  const savedName = new Map(saved);
  const rows: FinDeleteLogRow[] = found.map((r) => {
    const snapshot = parseSnapshot(r.before);
    const actorName = r.actorId ? (userName.get(r.actorId) ?? savedActorName(snapshot) ?? r.actorId) : savedActorName(snapshot);
    return {
      id: r.id,
      at: r.createdAt.toISOString(),
      actorId: r.actorId,
      actorName,
      kind: snapshot?.kind ?? kindOfEntity(r.entityType),
      entityId: r.entityId,
      code: snapshot?.code ?? null,
      summary: snapshot?.summary ?? "",
      snapshot,
    };
  });
  const actors = actorIds
    .map((id) => ({ value: id, label: userName.get(id) ?? savedName.get(id) ?? id }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi"));
  return { rows, total, page, pageCount, actors };
}
