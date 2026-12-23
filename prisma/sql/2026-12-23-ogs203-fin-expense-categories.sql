-- Ogs OS — OGS-203 (V6.3 Bổ sung · 10): danh mục chi Category / Sub-category theo file FO (03. OGS_FIN_Operations_Master, tab 02 COA &
-- Cost Centers, mục C — Anna duyệt 21/12, "không thêm, không bớt").
-- Bảng fin_expense_category / fin_expense_sub_category và các cột mới (fin_expense.category_id, sub_category_id, pit_rate, pit_amount,
-- client_request_id; fin_invoice.customer_id, project_id, installment, service_period, payment_method, client_request_id; 2 giá trị enum
-- FinRevenueType + enum FinPaymentMethod) do `prisma db push` tạo (chạy TRƯỚC file này). File này chỉ nạp dữ liệu danh mục ban đầu.
-- Không đụng dữ liệu cũ: khoản chi cũ giữ category_id / sub_category_id NULL ("Chưa phân loại"), hóa đơn cũ giữ payment_method NULL.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (ON CONFLICT DO NOTHING — dòng đã có, kể cả Finance đã sửa, giữ nguyên).
-- Không BEGIN / COMMIT. Quay lui: prisma/sql/manual/2026-12-23-ogs203-fin-expense-categories-rollback.sql (chạy tay).
-- in_pnl = false (Ghi P&L = No) cho account 334, 3383, 3335, 3331, 242; còn lại true.

-- ── 1. Category (cố định 4 dòng) ────────────────────────────────────────────────
INSERT INTO "fin_expense_category" ("id", "code", "name", "sort_order") VALUES
  ('fincat_cogs',    'COGS',    'COGS/Direct Cost',  1),
  ('fincat_ga',      'GA',      'G&A',               2),
  ('fincat_payroll', 'PAYROLL', 'Payroll',           3),
  ('fincat_sales',   'SALES',   'Sales & Marketing', 4)
ON CONFLICT DO NOTHING;

-- ── 2. Sub-category (Account_Code, Ghi P&L) ─────────────────────────────────────
INSERT INTO "fin_expense_sub_category" ("id", "category_id", "name", "account_code", "in_pnl", "active", "sort_order") VALUES
  ('finsub_cogs_01',    'fincat_cogs',    'Video Production',      '6321', true,  true, 1),
  ('finsub_cogs_02',    'fincat_cogs',    'Video KOC',             '6322', true,  true, 2),
  ('finsub_cogs_03',    'fincat_cogs',    'Livestream',            '6322', true,  true, 3),
  ('finsub_cogs_04',    'fincat_cogs',    'Freelancer',            '6323', true,  true, 4),
  ('finsub_cogs_05',    'fincat_cogs',    'Design',                '6324', true,  true, 5),
  ('finsub_cogs_06',    'fincat_cogs',    'Customer Service',      '6325', true,  true, 6),
  ('finsub_cogs_07',    'fincat_cogs',    'Bank Fee',              '6326', true,  true, 7),
  ('finsub_ga_01',      'fincat_ga',      'Domain & Hosting',      '6425', true,  true, 1),
  ('finsub_ga_02',      'fincat_ga',      'Software Subscription', '6425', true,  true, 2),
  ('finsub_ga_03',      'fincat_ga',      'Legal Fee',             '6427', true,  true, 3),
  ('finsub_ga_04',      'fincat_ga',      'Office Supplies',       '6428', true,  true, 4),
  ('finsub_ga_05',      'fincat_ga',      'Others',                '6428', true,  true, 5),
  ('finsub_ga_06',      'fincat_ga',      'Tax Consulting',        '6426', true,  true, 6),
  ('finsub_ga_07',      'fincat_ga',      'PIT',                   '3335', false, true, 7),
  ('finsub_ga_08',      'fincat_ga',      'Tax GTGT',              '3331', false, true, 8),
  ('finsub_ga_09',      'fincat_ga',      'Office Rent',           '242',  false, true, 9),
  ('finsub_payroll_01', 'fincat_payroll', 'Salary & Allowance',    '334',  false, true, 1),
  ('finsub_payroll_02', 'fincat_payroll', 'BHXH Employee',         '3383', false, true, 2),
  ('finsub_payroll_03', 'fincat_payroll', 'Freelancer',            '334',  false, true, 3),
  ('finsub_sales_01',   'fincat_sales',   'Commission',            '6411', true,  true, 1)
ON CONFLICT DO NOTHING;
