import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vi from "../../../messages/vi.json";
import en from "../../../messages/en.json";
import {
  bankFields,
  day,
  expenseFields,
  expenseSummary,
  FIN_DELETE_ACTION,
  FIN_DELETE_ENTITY,
  FIN_DELETE_FIELD_KEYS,
  FIN_DELETE_KINDS,
  finDeleteAuditHiddenWhere,
  finDeleteLogHref,
  finDeleteLogWhere,
  invoiceFields,
  invoiceSummary,
  isFinDeleteAuditRow,
  kindOfEntity,
  makeSnapshot,
  moment,
  money,
  pageCountOf,
  parseFinDeleteLogFilters,
  parseSnapshot,
  percent,
  type ExpenseFacts,
  type InvoiceFacts,
} from "./fin-delete-log-model";

const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const val = (fields: { k: string; v: string }[], k: string) => fields.find((f) => f.k === k)?.v;

test("định dạng người đọc được: tiền, %, ngày (cột Date), thời điểm (giờ VN)", () => {
  assert.equal(money(12000000), "12.000.000 ₫");
  assert.equal(money("1234567.4"), "1.234.567 ₫");
  assert.equal(money(0), "0 ₫");
  assert.equal(money(-5000), "-5.000 ₫");
  assert.equal(money(null), null);
  assert.equal(percent(10), "10%");
  assert.equal(percent("7.5"), "7,5%");
  assert.equal(day(d("2027-01-02")), "02/01/2027");
  assert.equal(day(null), null);
  assert.equal(moment(new Date("2027-01-01T18:30:00Z")), "02/01/2027 01:30");
});

const invoice: InvoiceFacts = {
  code: "INV-2027-001",
  invoiceNo: "0001234",
  customer: { name: "Công ty ABC", code: "CUS001" },
  contract: { code: "CON001", title: "HĐ dịch vụ" },
  project: { name: "Dự án X", code: "PRJ001" },
  revenueType: "REVENUE",
  paymentMethod: "TRANSFER",
  installment: null,
  servicePeriod: "",
  issueDate: d("2027-01-02"),
  dueDate: null,
  revenueRecognitionDate: null,
  amountExVat: "10000000",
  vatRate: "10",
  docUrl: "https://example.com/inv.pdf",
  note: "Ghi chú",
  dataSource: "OS",
  sourceContractCode: null,
  createdBy: { name: "Kế toán A" },
  createdAt: new Date("2027-01-01T03:00:00Z"),
};

test("AC1: nội dung cũ hóa đơn đủ để nhập lại — số tiền, VAT, ngày, khách (tên + mã), link, ghi chú; bỏ ô trống", () => {
  const f = invoiceFields(invoice);
  assert.equal(val(f, "code"), "INV-2027-001");
  assert.equal(val(f, "customer"), "Công ty ABC (CUS001)");
  assert.equal(val(f, "amountExVat"), "10.000.000 ₫");
  assert.equal(val(f, "vatRate"), "10%");
  assert.equal(val(f, "vatAmount"), "1.000.000 ₫");
  assert.equal(val(f, "amountGross"), "11.000.000 ₫");
  assert.equal(val(f, "issueDate"), "02/01/2027");
  assert.equal(val(f, "revenueType"), "Dịch vụ");
  assert.equal(val(f, "paymentMethod"), "Chuyển khoản");
  assert.equal(val(f, "docUrl"), "https://example.com/inv.pdf");
  assert.equal(val(f, "note"), "Ghi chú");
  assert.equal(val(f, "installment"), undefined);
  assert.equal(val(f, "servicePeriod"), undefined);
  assert.equal(invoiceSummary(invoice), "11.000.000 ₫ · Công ty ABC");
});

const expense: ExpenseFacts = {
  code: "EXP-2027-0001",
  date: d("2027-01-02"),
  vendor: { name: "NCC Lương", code: "VEN001" },
  costCenter: { name: "Vận hành chung", code: "CC02" },
  contract: null,
  project: null,
  category: { name: "Payroll", code: "PAYROLL" },
  subCategory: { name: "Lương", accountCode: "334" },
  description: "Lương tháng 12",
  amountExVat: 20000000,
  vatRate: 0,
  pitRate: 10,
  pitAmount: 2000000,
  pitWithheld: 2000000,
  fxFeePct: null,
  fxFeeAmount: null,
  dueDate: null,
  bankCode: null,
  docUrl: null,
  approvalStatus: "DA_DUYET",
  approvedBy: { name: "CEO" },
  approvedAt: new Date("2027-01-02T02:00:00Z"),
  rejectReason: null,
  accountOverride: null,
  excludeFromPnl: false,
  foApprovalStatus: null,
  dataSource: null,
  createdBy: null,
  createdAt: null,
};

test("khoản chi: ghi đủ lương (CEO xem đủ — G2), loại chi, tổng phải trả (trừ TNCN khấu trừ)", () => {
  const f = expenseFields(expense);
  assert.equal(val(f, "amountExVat"), "20.000.000 ₫");
  assert.equal(val(f, "payable"), "18.000.000 ₫");
  assert.equal(val(f, "category"), "Payroll");
  assert.equal(val(f, "subCategory"), "Lương");
  assert.equal(val(f, "accountCode"), "334");
  assert.equal(val(f, "approvalStatus"), "Đã duyệt");
  assert.equal(val(f, "excludeFromPnl"), undefined);
  assert.match(expenseSummary(expense), /^18\.000\.000 ₫ · NCC Lương · Lương tháng 12$/);
});

test("giao dịch NH: số tài khoản / TK đối ứng ghi đủ", () => {
  const f = bankFields({
    code: "BNK-2027-0001",
    date: d("2027-01-02"),
    direction: "OUT",
    amount: 5000000,
    account: "VCB 0011223344",
    counterparty: "NCC A",
    counterBank: "ACB",
    counterAccount: "123456789",
    content: "TT HĐ",
    reference: null,
    txnTime: null,
    fee: null,
    feeVat: null,
    statementBalance: null,
    cashflowCategory: null,
    reviewFlag: null,
    note: null,
    sourceFile: "OS",
    createdBy: null,
    createdAt: null,
  });
  assert.equal(val(f, "direction"), "Ra");
  assert.equal(val(f, "account"), "VCB 0011223344");
  assert.equal(val(f, "counterAccount"), "123456789");
});

test("snapshot: đọc lại đúng cái đã ghi; dữ liệu hỏng → bỏ phần hỏng / null, không ném lỗi", () => {
  const snap = makeSnapshot({
    kind: "expense",
    code: "EXP-1",
    summary: "s",
    fields: [{ k: "code", v: "EXP-1" }],
    lists: [
      { key: "approvals", rows: [[{ k: "action", v: "CEO duyệt" }]] },
      { key: "payments", rows: [] },
    ],
    cascade: [{ kind: "bank_match", code: "MAT-0001", effect: "deleted", fields: [{ k: "amount", v: "1 ₫" }] }],
  });
  assert.equal(snap.lists.length, 1, "danh sách rỗng bị bỏ");
  const round = parseSnapshot(JSON.parse(JSON.stringify({ ...snap, actor: { name: "An", username: "an" } })));
  assert.deepEqual(round, { ...snap, actor: { name: "An", username: "an" } });
  assert.equal(parseSnapshot(null), null);
  assert.equal(parseSnapshot({ v: 2, kind: "expense" }), null);
  assert.equal(parseSnapshot({ v: 1, kind: "lạ" }), null);
  const broken = parseSnapshot({ v: 1, kind: "invoice", fields: [{ k: 1 }, { k: "code", v: "X" }], lists: "x", cascade: [{ kind: "x" }] });
  assert.deepEqual(broken?.fields, [{ k: "code", v: "X" }]);
  assert.deepEqual(broken?.cascade, []);
});

test("bộ lọc: giá trị lạ bị bỏ, Từ > Đến đổi chỗ, ngày theo giờ VN, Đến = hết ngày", () => {
  const f = parseFinDeleteLogFilters({ from: "2027-01-05", to: "2027-01-02", kind: "expense", actor: "abc123", page: "3" });
  assert.deepEqual(f, { from: "2027-01-02", to: "2027-01-05", kind: "expense", actor: "abc123", page: 3 });
  assert.deepEqual(parseFinDeleteLogFilters({ from: "2027-02-30", kind: "xx", actor: "a b", page: "-1" }), {
    from: null,
    to: null,
    kind: null,
    actor: null,
    page: 1,
  });
  const where = finDeleteLogWhere(f);
  assert.equal(where.action, FIN_DELETE_ACTION);
  assert.equal(where.entityType, "fin_expense");
  assert.equal(where.actorId, "abc123");
  assert.equal(where.createdAt?.gte?.toISOString(), "2027-01-01T17:00:00.000Z");
  assert.equal(where.createdAt?.lt?.toISOString(), "2027-01-05T17:00:00.000Z");
  assert.deepEqual(finDeleteLogWhere(parseFinDeleteLogFilters({})), { action: FIN_DELETE_ACTION });
  assert.equal(pageCountOf(0), 1);
  assert.equal(pageCountOf(41), 3);
  assert.equal(finDeleteLogHref(f, { page: 1 }), "/finance/deleted-log?from=2027-01-02&to=2027-01-05&kind=expense&actor=abc123");
  assert.equal(finDeleteLogHref(parseFinDeleteLogFilters({})), "/finance/deleted-log");
});

test("loại chứng từ ↔ entity_type 1-1; dòng nhật ký xoá nhận diện được để lọc ở chỗ khác", () => {
  assert.equal(new Set(Object.values(FIN_DELETE_ENTITY)).size, FIN_DELETE_KINDS.length);
  for (const k of FIN_DELETE_KINDS) assert.equal(kindOfEntity(FIN_DELETE_ENTITY[k]), k);
  assert.equal(kindOfEntity("user"), null);
  assert.ok(isFinDeleteAuditRow({ action: "finance.delete" }));
  assert.ok(!isFinDeleteAuditRow({ action: "user.delete" }));
  assert.deepEqual(finDeleteAuditHiddenWhere(), { NOT: { action: "finance.delete" } });
});

test("màn dịch đủ: mọi khoá trường / loại / danh sách / kéo theo có chữ vi + en", () => {
  for (const [name, msgs] of [["vi", vi], ["en", en]] as const) {
    const dl = (msgs as unknown as { components: { finance: { deleteLog: Record<string, Record<string, string>> } } }).components.finance.deleteLog;
    for (const k of FIN_DELETE_FIELD_KEYS) assert.ok(dl.field[k], `${name}: thiếu field.${k}`);
    for (const k of FIN_DELETE_KINDS) assert.ok(dl.kind[k], `${name}: thiếu kind.${k}`);
    for (const k of ["approvals", "payments"]) assert.ok(dl.list[k], `${name}: thiếu list.${k}`);
    for (const k of ["deleted", "soft_deleted", "unlinked"]) assert.ok(dl.effect[k], `${name}: thiếu effect.${k}`);
  }
  assert.equal(
    (vi as unknown as { components: { finance: { deleteLog: { ghiChuCoDinh: string } } } }).components.finance.deleteLog.ghiChuCoDinh,
    "Chứng từ xoá trước ngày phát hành tính năng này không lấy lại được.",
  );
});

// ---------- Nối dây (đọc mã nguồn): ghi nhật ký sau bước kiểm chặn, trước lệnh xoá, cùng giao dịch ----------

/** Thân 1 hàm export trong file. */
function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy ${name}`);
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end);
}

function assertOrder(fn: string, parts: readonly string[], label: string) {
  let at = -1;
  for (const p of parts) {
    const i = fn.indexOf(p, at + 1);
    assert.ok(i > at, `${label}: "${p}" phải nằm sau bước trước`);
    at = i;
  }
}

test("AC1 + AC2: 8 hàm xoá ghi đúng 1 dòng nhật ký, sau mọi bước kiểm chặn, ngay trước lệnh xoá, trong $transaction", () => {
  const cases: [file: string, fn: string, order: string[]][] = [
    ["src/actions/finance-invoices.ts", "deleteFinInvoice", ["db.$transaction", "deleteInvoice", "assertDocHasNoMatches", "assertPeriodsOpen", "writeFinDeleteLog", "finInvoice.delete"]],
    ["src/actions/finance-invoices.ts", "deleteFinInvoiceLeg", ["db.$transaction", "assertPeriodsOpen", "writeFinDeleteLog", "removeLegacyMatch", "finInvoiceLeg.delete"]],
    ["src/actions/finance-expenses.ts", "deleteFinExpense", ["db.$transaction", "assertPeriodsOpen", "expenseHasPayments", "expenseSnapshot", "removeLegacyMatch", "assertDocHasNoMatches", "writeFinDeleteLog", "finExpense.delete"]],
    ["src/actions/finance-expenses.ts", "deleteFinExpensePayment", ["db.$transaction", "expensePaymentSnapshot", "softDeleteExpensePayment", "writeFinDeleteLog"]],
    ["src/actions/finance-bank.ts", "deleteFinBankTransaction", ["db.$transaction", "bankHasPayments", "bankHasMatches", "deleteBank", "assertPeriodsOpen", "writeFinDeleteLog", "finBankTransaction.delete"]],
    ["src/actions/finance-bank.ts", "deleteFinBankMatch", ["db.$transaction", "assertPeriodsOpen", "bankMatchSnapshot", "softDeleteExpensePayment", "unlinkLegacy", "writeFinDeleteLog", "finBankMatch.delete"]],
    ["src/actions/finance-vendors.ts", "deleteFinVendor", ["db.$transaction", "deleteVendor", "writeFinDeleteLog", "finVendor.delete"]],
    ["src/actions/finance-contracts.ts", "deleteFinContract", ["db.$transaction", "deleteContract", "writeFinDeleteLog", "finContract.delete"]],
  ];
  for (const [file, name, order] of cases) {
    const fn = body(read(file), name);
    assertOrder(fn, order, name);
    assert.equal((fn.match(/writeFinDeleteLog\(/g) ?? []).length, 1, `${name}: đúng 1 lần ghi`);
  }
});

test("AC3: trang + action đọc chỉ CEO (kiểm ở máy chủ trước khi đọc); action không mở cho API / MCP", () => {
  const server = read("src/lib/finance/fin-delete-log-server.ts");
  assert.match(server, /if \(!isCeoCaller\(session\)\) return false;\n\s*return isSystemCeoUser\(session\.user\.id\);/);
  const load = body(server, "loadFinDeleteLog");
  assert.ok(load.indexOf("assertFinDeleteLogAccess(session)") < load.indexOf("db.auditLog"), "kiểm quyền trước khi đọc");
  const page = read("src/app/(dashboard)/finance/deleted-log/page.tsx");
  assert.match(page, /if \(!\(await canViewFinDeleteLog\(session\)\)\) forbidden\(\);/);
  const action = read("src/actions/finance-delete-log.ts");
  assert.match(action, /loadFinDeleteLog\(session, filters\)/);
  assert.ok(!/auditLog\.(update|delete|create)/.test(action + server.replace(/tx\.auditLog\.create/, "")), "không có sửa / xoá nhật ký");
  assert.match(read("src/lib/agent/os-actions-model.ts"), /\/\^finance-\//);
});

test("AC6: khối lịch sử tài khoản / vai (chỗ đọc audit_log duy nhất ngoài màn này) luôn bỏ dòng nhật ký xoá Tài chính", () => {
  const history = read("src/lib/audit/audit-history.ts");
  assert.match(history, /finDeleteAuditHiddenWhere\(\),/);
  assert.match(history, /!isFinDeleteAuditRow\(r\)/);
});
