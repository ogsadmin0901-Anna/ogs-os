import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, FINANCE_RECON_GRANTS, PERMISSIONS } from "@/lib/rbac/catalog";
import { hasPermission } from "@/lib/rbac/permission-model";
import { expenseSchema, parseFinanceInput } from "./finance-model";
import { buildAging } from "./finance-formulas";
import { buildSheet06A, type MatchSource } from "./bank-sheet06-model";
import { arapApiDto, matRowApiDto, reconciliationApiDto } from "./recon-arap-api";

// OGS-202: quyền riêng finance.recon.view (catalog ↔ file SQL), chặn quyền ở trang / API / loader, cột Hạn thanh toán của khoản chi, dạng
// JSON của API 2 tab.

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");
const SQL_FILE = "prisma/sql/2026-12-23-ogs202-expense-due-date-recon-perm.sql";
const code = (src: string) => src.replace(/--[^\n]*/g, "");

test("AC4: quyền riêng chỉ cấp cho ceo, v63_ceo, v63_fin, accountant — HR cũ và vai khác không có", () => {
  const holders = Object.entries(DEFAULT_ROLE_GRANTS)
    .filter(([, keys]) => keys.includes("finance.recon.view"))
    .map(([role]) => role)
    .sort();
  // OGS-226: vai gộp Tài chính & Nhân sự có quyền của Finance (cấp qua file SQL vai gộp, không nằm trong FINANCE_RECON_GRANTS).
  assert.deepEqual(holders, ["accountant", "ceo", "v63_ceo", "v63_fin", "v63_finppl"]);
  assert.deepEqual(Object.keys(FINANCE_RECON_GRANTS).sort(), holders.filter((r) => r !== "v63_finppl"));
  const grantsOf = (role: string) => ({ isAdmin: false, isSystem: false, keys: new Set<string>(DEFAULT_ROLE_GRANTS[role] ?? []), v63Role: null });
  for (const role of ["hr", "hr_admin", "v63_mgr", "v63_staff", "v63_ppl", "qa", "dev", "sale", "operation"]) {
    assert.equal(hasPermission(grantsOf(role), "finance.recon.view"), false, role);
  }
  for (const role of holders) assert.equal(hasPermission(grantsOf(role), "finance.recon.view"), true, role);
});

test("file SQL OGS-202: thêm cột due_date chạy lại an toàn, không BEGIN / COMMIT / lệnh psql; cấp quyền đúng FINANCE_RECON_GRANTS", () => {
  const sql = read(SQL_FILE);
  const body = code(sql);
  assert.doesNotMatch(body, /\b(BEGIN|COMMIT)\b/i);
  assert.doesNotMatch(sql, /^\\/m);
  assert.doesNotMatch(body, /\b(DELETE|UPDATE|DROP|TRUNCATE)\b/i);
  assert.match(body, /ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "due_date" DATE;/);
  assert.equal((body.match(/INSERT INTO/g) ?? []).length, (body.match(/ON CONFLICT DO NOTHING;/g) ?? []).length);
  const pairs = [...body.matchAll(/\('(\w+)', '(finance\.recon\.view)'\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(pairs, Object.keys(FINANCE_RECON_GRANTS).sort());
  const label = PERMISSIONS.find((p) => p.key === "finance.recon.view")?.label;
  assert.ok(label && body.includes(`('finance.recon.view', 'finance', '${label}')`), "dòng permission khớp catalog");
  assert.match(body, /r\."isSystem" = true AND r\."isAdmin" = false/);
  // Cột trong schema khớp tên cột của file SQL.
  assert.match(read("prisma/schema.prisma"), /dueDate\s+DateTime\?\s+@map\("due_date"\) @db\.Date/);
});

test("AC4: trang, API, loader kiểm quyền riêng TRƯỚC khi đọc", () => {
  const page = read("src/app/(dashboard)/finance/page.tsx");
  // OGS-404: Đối soát là sub-tab của tab Ngân hàng & Đối soát — needsReconPermission gồm tab AR & AP + sub-tab Đối soát; sub-tab ẩn khi thiếu quyền.
  assert.match(page, /const canRecon = await canViewFinanceRecon\(session\.user\.id\);\n\s*if \(!canRecon && needsReconPermission\(loc\)\) forbidden\(\);/);
  assert.match(page, /FINANCE_TABS\.filter\(\(x\) => canRecon \|\| !FINANCE_RECON_TABS\.includes\(x\.key\)\)/);
  assert.match(page, /\.filter\(\(sub\) => canRecon \|\| !FINANCE_RECON_SUBTABS\.includes\(sub\)\)/);
  for (const route of ["src/app/api/v1/finance-reconciliation/route.ts", "src/app/api/v1/finance-arap/route.ts"]) {
    const src = read(route);
    assert.match(src, /apiV1Route\(async \(\{ session, request \}\) => \{\n\s*if \(!\(await canViewFinanceRecon\(session\.user\.id\)\)\) throw new ApiV1Error\(403, FORBIDDEN_BODY\.error\);/, route);
  }
  const queries = read("src/lib/finance/finance-queries.ts");
  for (const fn of ["loadReconciliation", "loadArApAging"]) {
    assert.match(queries, new RegExp(`export async function ${fn}\\([^)]*\\)[^\\n]*\\{\\n\\s*await requireFinanceRecon\\(\\);`), fn);
  }
  // Quyền riêng: kiểm theo khoá quyền, không theo tên vai trò.
  const access = read("src/lib/finance/finance-access.ts");
  assert.match(access, /can\(userId, "finance\.recon\.view"\)/);
  assert.match(access, /can\(result\.session\.user\.id, "finance\.recon\.view"\)/);
});

test("AC6: Hạn thanh toán của khoản chi không bắt buộc — trống vẫn lưu, có ngày thì giữ đúng ngày, sai thì báo lỗi", () => {
  const base = { date: "2027-03-01", costCenterId: "cc1", amountExVat: 1_000_000, vatRate: 10 };
  assert.equal(parseFinanceInput(expenseSchema, base).dueDate, null);
  assert.equal(parseFinanceInput(expenseSchema, { ...base, dueDate: "" }).dueDate, null);
  assert.equal(parseFinanceInput(expenseSchema, { ...base, dueDate: "2027-03-20" }).dueDate?.toISOString(), "2027-03-20T00:00:00.000Z");
  assert.throws(() => parseFinanceInput(expenseSchema, { ...base, dueDate: "2027-02-30" }), /Hạn thanh toán không hợp lệ/);
  // Action sửa khoản chi giữ luật khóa kỳ đang có (kỳ của ngày chi cũ + mới) — chặn sửa Hạn thanh toán của khoản chi ở kỳ đã chốt.
  assert.match(read("src/actions/finance-expenses.ts"), /await requireFinanceManage\(\);[\s\S]*await assertPeriodsOpen\(tx, \[old\.date, data\.date\]\);/);
});

test("API: dòng khớp (bảng A sheet 06) đúng 6 trường theo thứ tự; tuổi nợ có 5 khoảng (OGS-405: + Không có hạn) + màu cảnh báo", () => {
  const src = (over: Partial<MatchSource> & { id: string }): MatchSource => ({
    code: `MAT-${over.id}`,
    bankId: "b1",
    bankCode: "BNK-2027-0001",
    bankDate: "2027-03-05",
    docType: "INV",
    docCode: "INV-2027-001",
    docRecordId: "i1",
    docDate: "2027-03-01",
    docNeed: 10_000_000,
    amount: 10_000_000,
    source: "Thủ công",
    note: null,
    legacy: false,
    ...over,
  });
  const rows = buildSheet06A([src({ id: "0001" }), src({ id: "0002", bankId: "b2", bankCode: "BNK-2027-0002", docType: "OTH", docCode: "LAI-T3", docRecordId: null, docDate: null, docNeed: null, amount: 5_000 })]);
  assert.deepEqual(Object.keys(matRowApiDto(rows[0])), ["match_id", "bank_txn_id", "doc_type", "doc_id", "amount_matched", "line_status"]);
  const dto = reconciliationApiDto({ from: "2027-03-01", to: "2027-03-31", status: null }, rows);
  assert.equal(dto.bank_count, 2);
  assert.deepEqual(dto.rows, [
    { match_id: "MAT-0001", bank_txn_id: "BNK-2027-0001", doc_type: "INV", doc_id: "INV-2027-001", amount_matched: 10_000_000, line_status: "MATCHED" },
    { match_id: "MAT-0002", bank_txn_id: "BNK-2027-0002", doc_type: "OTH", doc_id: "LAI-T3", amount_matched: 5_000, line_status: "UNMATCHED" },
  ]);
  const today = new Date("2027-03-10T00:00:00Z");
  const aging = buildAging([{ id: "e1", code: "EXP-2027-0001", label: null, dueDate: today, outstanding: 2_200_000 }], today);
  const arap = arapApiDto({ asOf: "2027-03-10", ar: aging, ap: buildAging([], today) });
  assert.equal(arap.ar.buckets.length, 5);
  // OGS-405: trường mới — Sắp đến hạn (0–7 ngày, nằm trong Chưa đến hạn); dòng không có thông tin thêm giữ đúng 8 trường cũ.
  assert.deepEqual(arap.ar.due_soon, { total: 2_200_000, count: 1 });
  assert.deepEqual(arap.ar.items[0], {
    id: "e1",
    code: "EXP-2027-0001",
    label: null,
    due_date: "2027-03-10",
    days_overdue: 0,
    bucket: "NOT_DUE",
    alert: "red",
    outstanding: 2_200_000,
  });
  assert.equal(arap.ap.total, 0);
});
