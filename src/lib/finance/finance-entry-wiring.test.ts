import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-203 — phần nối dây (đọc mã nguồn): chặn quyền ở MÁY CHỦ trước khi ghi / đọc (AC4), chống Lưu 2 lần (AC2), P&L loại khoản chi
// không Ghi P&L ở mọi chỗ tính (AC8). Phần tính toán có test riêng (finance-export-model / finance-idempotency / finance-scope).

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

/** Thân hàm export `name` (tới hàm export kế tiếp). */
function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy ${name}`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

test("AC4: tạo Thu / Chi / Sub-category kiểm finance.manage TRƯỚC mọi thứ (CEO chỉ có finance.view → bị chặn)", () => {
  const invoices = read("src/actions/finance-invoices.ts");
  const expenses = read("src/actions/finance-expenses.ts");
  for (const [src, fn] of [
    [invoices, "createFinInvoice"],
    [invoices, "updateFinInvoice"],
    [expenses, "createFinExpense"],
    [expenses, "updateFinExpense"],
    [expenses, "createFinExpenseSubCategory"],
  ] as const) {
    const b = body(src, fn);
    const guard = b.indexOf("await requireFinanceManage()");
    assert.ok(guard > 0, `${fn} thiếu requireFinanceManage`);
    assert.ok(guard < b.indexOf("parseFinanceInput"), `${fn}: kiểm quyền phải trước khi đọc dữ liệu gửi lên`);
  }
});

test("AC4: GET /api/finance/export — 401 chưa đăng nhập, 403 khi không có finance.view, kiểm trước khi đọc số", () => {
  const src = read("src/app/api/finance/export/route.ts");
  const guard = src.indexOf('if (!viewer.canView) return plain("Forbidden", 403);');
  assert.ok(src.indexOf('if (!session) return plain("Unauthorized", 401);') > 0);
  assert.ok(guard > 0, "thiếu 403");
  assert.ok(src.indexOf("buildExportSheets(") > guard, "đọc số sau khi kiểm quyền");
});

test("AC2: tạo Thu / Chi qua createOnce + client_request_id; form gửi 1 mã / lần mở và chặn bấm lại khi đang gửi", () => {
  for (const file of ["src/actions/finance-invoices.ts", "src/actions/finance-expenses.ts"]) {
    const src = read(file);
    assert.match(src, /createOnce\(\{\s*requestId: data\.clientRequestId/);
    assert.match(src, /clientRequestId: data\.clientRequestId/);
  }
  const forms = read("src/components/finance/finance-forms.tsx");
  assert.match(forms, /const \[requestId\] = useState\(newRequestId\)/);
  assert.match(forms, /createFinInvoice\(\{ \.\.\.input, clientRequestId: requestId \}\)/);
  assert.match(forms, /createFinExpense\(\{ \.\.\.input, clientRequestId: requestId \}\)/);
  assert.match(forms, /if \(sending\.current\) return;/);
});

test("AC8: khoản chi không Ghi P&L bị loại ở tab P&L, Dashboard, file xuất P&L và COGS hợp đồng", () => {
  assert.match(read("src/lib/finance/pnl-queries.ts"), /\{ date: range \}, PNL_EXPENSE_WHERE, expenseWhere\)/);
  assert.match(read("src/lib/finance/pnl-queries.ts"), /aggregate\(\{ where: andWhere<Prisma\.FinExpenseWhereInput>\(\{ date: range \}, PNL_EXPENSE_WHERE\)/);
  assert.match(read("src/lib/finance/finance-v63-queries.ts"), /\{ date: periodDates \}, PNL_EXPENSE_WHERE, expenseScope\(f\)\)/);
  assert.match(read("src/lib/finance/finance-export.ts"), /\{ date: range \}, PNL_EXPENSE_WHERE, expenseScope\(f\)\)/);
  assert.match(read("src/lib/finance/finance-queries.ts"), /expenses: \{ where: PNL_EXPENSE_WHERE, select: \{ amountExVat: true, fxFeeAmount: true \} \}/);
});
