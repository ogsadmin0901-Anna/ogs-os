import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-432 — phần nối dây (đọc mã nguồn): quyền kiểm ở MÁY CHỦ (AC7), khoản nhập vào luôn Chờ duyệt, nút chỉ hiện với người có quyền,
// công thức Phải trả dùng chung ở mọi màn (tab Chi phí, Phải trả, Dashboard, CEO, file xuất), P&L loại khoản Không ghi P&L + cộng phí ngoại tệ.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy ${name}`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

const firstAwait = (fn: string) => /\{\s*(?:const [^=]+=\s*)?await (\w+)\(/.exec(fn)?.[1];

test("AC7: nhập khoản chi cần finance.manage (kiểm đầu tiên); duyệt một lượt cần quyền duyệt CEO — cả khi gọi thẳng máy chủ", () => {
  const src = read("src/actions/finance-expense-import.ts");
  assert.equal(firstAwait(body(src, "previewExpenseImport")), "requireFinanceManage");
  assert.equal(firstAwait(body(src, "confirmExpenseImport")), "requireFinanceManage");
  assert.equal(firstAwait(body(src, "previewFoBatchApproval")), "requireFinanceExpenseApprover");
  assert.equal(firstAwait(body(src, "approveFoBatch")), "requireFinanceExpenseApprover");
});

test("AC7: người chỉ có quyền nhập không làm khoản chi thành Đã duyệt — lưu luôn CHO_DUYET, không có DA_DUYET ở đường nhập", () => {
  const confirm = body(read("src/actions/finance-expense-import.ts"), "confirmExpenseImport");
  assert.match(confirm, /approvalStatus: "CHO_DUYET"/);
  assert.doesNotMatch(confirm, /DA_DUYET/);
  assert.doesNotMatch(confirm, /finExpensePayment/, "không tạo đợt chi từ Paid Amount");
  assert.match(confirm, /assertPeriodsOpen\(/, "kỳ đã chốt → chặn lưu");
  const batch = body(read("src/actions/finance-expense-import.ts"), "approveFoBatch");
  assert.match(batch, /assertPeriodsOpen\(/, "kỳ đã chốt → chặn duyệt");
});

test("nút chỉ hiện với người có quyền: Nhập khoản chi = finance.manage; Duyệt một lượt = quyền duyệt CEO", () => {
  const page = read("src/app/(dashboard)/finance/page.tsx");
  assert.match(page, /importExpenses: viewer\.canManage && expenseList/);
  assert.match(page, /canFoBatch = loc\.tab === "expense" && loc\.sub === "expenses" && \(await canApproveFinExpense\(session\.user\.id\)\)/);
  const frame = read("src/components/finance/finance-frame.tsx");
  assert.match(frame, /actions\.importExpenses && <ExpenseImportButton \/>/);
  assert.match(frame, /actions\.approveFoBatch && <FoBatchApproveButton \/>/);
});

test("Phải trả dùng chung công thức mới (thuế TNCN, phí ngoại tệ) ở đợt chi, tab Chi phí, Phải trả / CEO, Trang chủ Finance", () => {
  assert.match(read("src/lib/finance/expense-payments.ts"), /gross: expensePayableOf\(payablePartsOf\(row\)\)/);
  const q = read("src/lib/finance/finance-queries.ts");
  assert.match(q, /const payable = expensePayableOf\(/);
  assert.match(q, /const gross = expensePayableOf\(payablePartsOf\(e\)\)/, "AP aging (tab Phải trả, Dashboard, CEO)");
  assert.match(read("src/lib/finance/finance-dashboard-model.ts"), /expensePayableOf\(e\) - \(e\.paid \?\? 0\)/);
});

test("Đối soát: Số chứng từ cần khớp / gợi ý khớp / dòng OS (cũ) của EXP = Tổng phải trả, không còn gồm VAT thô", () => {
  const q = read("src/lib/finance/finance-queries.ts");
  assert.match(q, /exp \? expensePayableOf\(payablePartsOf\(exp\)\)/, "Bảng A + file xuất sheet 06");
  assert.doesNotMatch(q, /withVat\(num\(e(xp)?\.amountExVat\)/, "không còn EXP tính bằng withVat");
  const sync = body(read("src/lib/finance/bank-match-sync.ts"), "syncExpenseMatch");
  assert.match(sync, /amount: expensePayableOf\(/);
  assert.match(sync, /pitWithheld: true, fxFeeAmount: true/);
});

test("sửa khoản chi: tính lại thuế TNCN / phí ngoại tệ; đổi số → bỏ nhãn Approved của FO; CEO từ chối → bỏ nhãn", () => {
  const src = read("src/actions/finance-expenses.ts");
  const upd = body(src, "updateFinExpense");
  assert.match(upd, /withholdingsAfterEdit\(/);
  assert.match(upd, /\.\.\.withholdings,/);
  assert.match(upd, /changed \? \{ foApprovalStatus: null \}/);
  assert.match(body(src, "rejectFinExpense"), /foApprovalStatus: null/);
});

test("P&L: phí ngoại tệ cộng vào chi phí ở tab P&L, Tổng quan, file xuất P&L, CEO", () => {
  for (const f of ["src/lib/finance/pnl-queries.ts", "src/lib/finance/finance-v63-queries.ts", "src/lib/finance/finance-export.ts", "src/lib/ceo/radar-server.ts"]) {
    assert.match(read(f), /pnlExpenseAmountOf\(\{ amountExVat: num\(e\.amountExVat\), fxFeeAmount:/, f);
  }
});
