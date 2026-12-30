import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, EXPLICIT_ONLY_PERMISSIONS, FINANCE_BANK_SHEET_GRANTS, PERMISSIONS } from "@/lib/rbac/catalog";
import { hasPermission } from "@/lib/rbac/permission-model";

// OGS-395: quyền riêng finance.bank.sheet cho 2 nút Nhập từ Sheet / Xuất Excel (FO) — catalog ↔ file SQL, chặn ở action / route / trang.

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");
const SQL_FILE = "prisma/sql/2026-12-30-ogs395-finance-bank-sheet-perm.sql";
const code = (src: string) => src.replace(/--[^\n]*/g, "");
const grantsOf = (role: string) => ({ isAdmin: false, isSystem: false, keys: new Set<string>(DEFAULT_ROLE_GRANTS[role] ?? []), v63Role: null });

test("AC5: chỉ CEO (cũ + V6.3) và Finance (+ vai gộp Tài chính & Nhân sự) có quyền — Kế toán và vai khác không", () => {
  const holders = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, keys]) => keys.includes("finance.bank.sheet"))
    .map(([role]) => role)
    .sort();
  assert.deepEqual(holders, ["ceo", "v63_ceo", "v63_fin", "v63_finppl"]);
  assert.deepEqual(Object.keys(FINANCE_BANK_SHEET_GRANTS).sort(), ["ceo", "v63_ceo", "v63_fin"]);
  for (const role of ["accountant", "hr", "hr_admin", "v63_mgr", "v63_staff", "v63_ppl", "qa", "dev", "sale", "operation"]) {
    assert.equal(hasPermission(grantsOf(role), "finance.bank.sheet"), false, role);
  }
  for (const role of holders) assert.equal(hasPermission(grantsOf(role), "finance.bank.sheet"), true, role);
  // Admin: theo bypass chung như mọi quyền Finance (không thêm luật riêng).
  assert.equal(EXPLICIT_ONLY_PERMISSIONS.has("finance.bank.sheet" as never), false);
});

test("file SQL OGS-395: chạy lại an toàn, không BEGIN / COMMIT / psql / sửa xoá; cấp đúng vai + nhãn khớp catalog", () => {
  const sql = read(SQL_FILE);
  const body = code(sql);
  assert.doesNotMatch(body, /\b(BEGIN|COMMIT)\b/i);
  assert.doesNotMatch(sql, /^\\/m);
  assert.doesNotMatch(body, /\b(DELETE|UPDATE|DROP|TRUNCATE)\b/i);
  assert.equal((body.match(/INSERT INTO/g) ?? []).length, (body.match(/ON CONFLICT DO NOTHING;/g) ?? []).length);
  const pairs = [...body.matchAll(/\('(\w+)', '(finance\.bank\.sheet)'\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(pairs, ["ceo", "v63_ceo", "v63_fin", "v63_finppl"]);
  const label = PERMISSIONS.find((p) => p.key === "finance.bank.sheet")?.label;
  assert.ok(label && body.includes(`('finance.bank.sheet', 'finance', '${label}')`), "dòng permission khớp catalog");
  assert.match(body, /r\."isSystem" = true AND r\."isAdmin" = false/);
});

test("AC5: action Nhập + route Xuất kiểm quyền riêng TRƯỚC khi đọc; trang chỉ hiện 2 nút khi có quyền, ở 2 tab", () => {
  const action = read("src/actions/finance-bank-sheet.ts");
  for (const fn of ["previewBankSheetImport", "confirmBankSheetImport"]) {
    assert.match(action, new RegExp(`export async function ${fn}\\(formData: FormData\\)[^{]*\\{\\n\\s*(const \\{ session \\} = )?await requireFinanceBankSheet\\(\\);`), fn);
  }
  const route = read("src/app/api/finance/bank-sheet-export/route.ts");
  assert.match(route, /if \(!session\) return plain\("Unauthorized", 401\);\n\s*if \(!\(await canUseFinanceBankSheet\(session\.user\.id\)\)\) return plain\("Forbidden", 403\);/);
  const access = read("src/lib/finance/finance-access.ts");
  assert.match(access, /export async function requireFinanceBankSheet[\s\S]*?can\(result\.session\.user\.id, "finance\.bank\.sheet"\)/);
  const exportSrc = read("src/lib/finance/finance-export.ts");
  assert.match(exportSrc, /export async function loadBankFoExport\(month: string \| null\): Promise<FoExportData> \{\n\s*await requireFinanceBankSheet\(\);/);
  const page = read("src/app/(dashboard)/finance/page.tsx");
  // OGS-404: 2 tab cũ gộp thành tab Ngân hàng & Đối soát (?tab=bank, cả 2 sub-tab).
  assert.match(page, /const canBankSheet = loc\.tab === "bank" && \(await canUseFinanceBankSheet\(session\.user\.id\)\);/);
  assert.match(page, /bankSheet: canBankSheet,/);
  const frame = read("src/components/finance/finance-frame.tsx");
  assert.match(frame, /\{actions\.bankSheet && \(/);
});

test("không ghi dữ liệu ngân hàng vào log ở phần Nhập / Xuất", () => {
  for (const f of ["src/actions/finance-bank-sheet.ts", "src/app/api/finance/bank-sheet-export/route.ts", "src/lib/finance/bank-fo-export.ts", "src/lib/finance/bank-fo-sheet-model.ts"]) {
    assert.doesNotMatch(code(read(f)), /console\.(log|info|warn|error)/, f);
  }
});
