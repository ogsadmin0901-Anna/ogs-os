import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-439 — phần nối dây (đọc mã nguồn) của Nhập Excel sheet 03: lần thu đi qua chốt chặn có sẵn, không tạo trùng, không tạo dòng khớp
// "OS (cũ)"; Nhập từ Sheet 05/06 sau đó nhận lại lần thu đã nhập (không trừ AR 2 lần); khách theo space Clients; tên file hóa đơn sheet 04.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

function body(src: string, name: string): string {
  const start = src.search(new RegExp(`(export )?async function ${name}\\(`));
  assert.ok(start >= 0, `không thấy ${name}`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

test("quyền: xem trước + xác nhận cần finance.manage, kiểm đầu tiên", () => {
  const src = read("src/actions/finance-invoice-import.ts");
  for (const fn of ["previewInvoiceImport", "confirmInvoiceImport"]) assert.match(body(src, fn), /^[^{]*\{\s*(const \{ session \} = )?await requireFinanceManage\(\)/);
});

test("xác nhận: đúng chữ ký bản xem trước; kỳ khóa chặn; lần thu qua assertLegBank, ghi chú nguồn, không tạo trùng, không tạo dòng khớp", () => {
  const confirm = body(read("src/actions/finance-invoice-import.ts"), "confirmInvoiceImport");
  assert.match(confirm, /importSignature\(r\.plan\)/);
  assert.match(confirm, /assertPeriodsOpen\(tx, \[\.\.\.creates.*collections.*updates/);
  assert.match(confirm, /assertLegBank\(tx, c\.bankTransactionId, c\.amount\)/);
  assert.match(confirm, /note: IMPORT_COLLECTION_NOTE/);
  assert.match(confirm, /finInvoiceLeg\.count\(\{ where: \{ invoiceId \} \}\)\) > 0\) throw new ImportChangedError/);
  assert.doesNotMatch(confirm, /syncLegMatch|finBankMatch/, "không tạo / sửa dòng khớp");
  // Cập nhật số tiền: chỉ amountExVat, đúng số cũ lúc xem trước.
  assert.match(confirm, /data: \{ amountExVat: u\.amountExVat \}/);
  assert.match(confirm, /!== u\.oldGross\) throw new ImportChangedError/);
});

test("khách theo mã: đánh dấu khách ở space Clients (khách thử ở space khác không gây trùng)", () => {
  const src = read("src/actions/finance-invoice-import.ts");
  assert.match(src, /findClientsSpaceId\(\)/);
  assert.match(src, /inClients: clientsSpaceId !== null && c\.spaceId === clientsSpaceId/);
});

test("Nhập từ Sheet 05/06 sau sheet 03: dòng khớp INV nhận lại lần thu đã nhập TRƯỚC khi kiểm / tạo lần thu mới", () => {
  const sync = read("src/lib/finance/bank-match-sync.ts");
  const fn = body(sync, "legForBankMatch");
  const adopt = fn.indexOf("if (await adoptImportedLeg(tx, match)) return;");
  assert.ok(adopt > 0);
  assert.ok(adopt < fn.indexOf("await assertLegBank(tx, match.bankTransactionId, match.amount)"));
  assert.ok(adopt < fn.indexOf("finInvoiceLeg.create"));
  const helper = body(sync, "adoptImportedLeg");
  assert.match(helper, /note: IMPORT_COLLECTION_NOTE, amount: match\.amount/);
  assert.match(helper, /assertLegBank\(tx, match\.bankTransactionId, match\.amount\)/);
  assert.match(helper, /legacyRef: legLegacyRef\(leg\.id\)/);
});

test("sheet 04: tên file hóa đơn lưu khi nhập, hiện ở chi tiết khoản chi, không vào Xuất Excel", () => {
  assert.match(body(read("src/actions/finance-expense-import.ts"), "confirmExpenseImport"), /invoiceFileName: c\.invoiceFileName/);
  assert.match(read("src/components/finance/expense-drawer.tsx"), /e\.invoiceFileName \?/);
  assert.doesNotMatch(read("src/lib/finance/expense-tab-model.ts"), /invoiceFileName/);
  assert.doesNotMatch(read("src/lib/finance/finance-export.ts"), /invoiceFileName/);
});
