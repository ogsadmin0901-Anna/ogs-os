-- Ogs OS — OGS-230: XEM TRƯỚC (CHỈ ĐỌC) trước khi gỡ kẹt Phát hành (lượt 40 → 50 đỏ ở bước 3 "prisma db push"). CHẠY TAY — phát hành KHÔNG
-- tự chạy file trong prisma/sql/manual/. File mở transaction READ ONLY và ROLLBACK ở cuối: không ghi gì vào DB.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-24-ogs230-xem-truoc.sql
--   (dùng psql để thấy cả các dòng NOTICE của mục 3)
--
-- Đọc kết quả:
--   1. Cột: client_request_id (fin_invoice, fin_expense) và dedupe_key (work_item) CHƯA có là bình thường (db push dừng từ lượt 40).
--      fin_invoice.contractId is_nullable = NO là bình thường (bản mới đổi thành không bắt buộc).
--   2. Index: work_item_task_code_uq PHẢI có (unique, trên task_code). 3 index *_key mới chưa có là bình thường.
--   3. NOTICE "trùng": phải là 0 ở mọi dòng. Khác 0 → DỪNG, gửi kết quả cho Dev (không chạy file tạo sẵn).
--   4. task_code trùng: phải 0 dòng.
--   5. File SQL của task chưa chạy: dự kiến đúng 5 file 23/12 (OGS-202, 203, 215 ×2, 217) — lượt phát hành xanh đầu tiên sẽ tự chạy.
--   6. Enum / ràng buộc: để đối chiếu.

BEGIN TRANSACTION READ ONLY;

-- ── 1. Cột liên quan ─────────────────────────────────────────────────────────────
SELECT table_name, column_name, data_type, character_maximum_length, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('fin_invoice', 'client_request_id'), ('fin_expense', 'client_request_id'), ('work_item', 'dedupe_key'),
    ('fin_invoice', 'contractId'), ('work_item', 'task_code'))
ORDER BY table_name, column_name;

-- ── 2. Index liên quan ───────────────────────────────────────────────────────────
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('work_item_task_code_uq', 'work_item_task_code_idx', 'work_item_dedupe_key_key',
                    'fin_invoice_client_request_id_key', 'fin_expense_client_request_id_key')
ORDER BY indexname;

-- ── 3. Dòng trùng ở 3 cột unique mới (chỉ đếm khi cột đã có) ─────────────────────
DO $$
DECLARE r record; n bigint;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('fin_invoice', 'client_request_id'), ('fin_expense', 'client_request_id'),
                                 ('work_item', 'dedupe_key')) AS t(tbl, col) LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = r.tbl AND column_name = r.col) THEN
      EXECUTE format('SELECT count(*) FROM (SELECT %I FROM %I WHERE %I IS NOT NULL GROUP BY 1 HAVING count(*) > 1) d',
                     r.col, r.tbl, r.col) INTO n;
      RAISE NOTICE '%.%: có cột, số giá trị trùng = %', r.tbl, r.col, n;
    ELSE
      RAISE NOTICE '%.%: chưa có cột (trùng = 0)', r.tbl, r.col;
    END IF;
  END LOOP;
END $$;

-- ── 4. task_code trùng (phải 0 dòng) + số việc chưa có mã ────────────────────────
SELECT "task_code", count(*) AS so_viec
FROM "work_item"
WHERE "task_code" IS NOT NULL
GROUP BY "task_code"
HAVING count(*) > 1
ORDER BY so_viec DESC, "task_code"
LIMIT 20;

SELECT count(*) AS tong_viec, count(*) FILTER (WHERE "task_code" IS NULL) AS viec_chua_co_ma FROM "work_item";

-- ── 5. File SQL của task (prisma/sql/20*.sql) CHƯA có trong ogs_sql_applied ─────
SELECT f.file AS chua_chay
FROM (VALUES
  ('2026-12-08-ogs57-crm-customer-cus.sql'),
  ('2026-12-08-ogs58-customer-finance-perm.sql'),
  ('2026-12-09-ogs35-project-code.sql'),
  ('2026-12-09-ogs37-chat-channel-kind.sql'),
  ('2026-12-09-ogs59-customer-contacts.sql'),
  ('2026-12-09-ogs60-crm-deal.sql'),
  ('2026-12-09-ogs64-live-shift.sql'),
  ('2026-12-10-ogs115-project-code-log.sql'),
  ('2026-12-10-ogs78-goal-business.sql'),
  ('2026-12-10-ogs79-weekly-capacity.sql'),
  ('2026-12-10-ogs83-data-hub.sql'),
  ('2026-12-10-ogs85-fin-pnl.sql'),
  ('2026-12-10-ogs87-ceo-hr-perms.sql'),
  ('2026-12-10-ogs90-lead-source-pmax.sql'),
  ('2026-12-10-ogs98-crm-service-categories.sql'),
  ('2026-12-10-ogs99-hub-links.sql'),
  ('2026-12-11-ogs124-status-colors.sql'),
  ('2026-12-11-ogs127-role-admin.sql'),
  ('2026-12-11-ogs131-crm-task-epic-types.sql'),
  ('2026-12-11-ogs134-customer-brief.sql'),
  ('2026-12-11-ogs141-view-all-work.sql'),
  ('2026-12-11-ogs145-freelancer.sql'),
  ('2026-12-11-ogs146-projects-datahub-view.sql'),
  ('2026-12-11-ogs148-hr-fin.sql'),
  ('2026-12-19-ogs166-v63-roles.sql'),
  ('2026-12-19-ogs168-account-status.sql'),
  ('2026-12-19-ogs169-clients.sql'),
  ('2026-12-19-ogs171-task-area.sql'),
  ('2026-12-19-ogs172-task-approvals.sql'),
  ('2026-12-19-ogs174-customer-team.sql'),
  ('2026-12-19-ogs176-quotes.sql'),
  ('2026-12-19-ogs176-r2-file-lock.sql'),
  ('2026-12-19-ogs177-annexes.sql'),
  ('2026-12-19-ogs178-budgets.sql'),
  ('2026-12-19-ogs180-notifications.sql'),
  ('2026-12-19-ogs181-search.sql'),
  ('2026-12-19-ogs182-revenue-type.sql'),
  ('2026-12-20-ogs184-user-theme.sql'),
  ('2026-12-20-ogs186-v63-perm-table.sql'),
  ('2026-12-21-ogs194-attendance-logs.sql'),
  ('2026-12-21-ogs201-hr-finance-view.sql'),
  ('2026-12-21-ogs207-hub-department-group.sql'),
  ('2026-12-22-ogs188-ceo-goal-ratios.sql'),
  ('2026-12-23-ogs192-ceo-alerts.sql'),
  ('2026-12-23-ogs195-ot.sql'),
  ('2026-12-23-ogs199-service-catalog-seed.sql'),
  ('2026-12-23-ogs202-expense-due-date-recon-perm.sql'),
  ('2026-12-23-ogs203-fin-expense-categories.sql'),
  ('2026-12-23-ogs206-agent-cost-first-import.sql'),
  ('2026-12-23-ogs212-project-close-renew.sql'),
  ('2026-12-23-ogs213-brand-nmv.sql'),
  ('2026-12-23-ogs215-ecom-ops.sql'),
  ('2026-12-23-ogs215-recurrence.sql'),
  ('2026-12-23-ogs217-google-event-link.sql'),
  ('2026-12-23-ogs218-project-brand.sql')
) AS f(file)
LEFT JOIN "ogs_sql_applied" a ON a."file" = f.file
WHERE a."file" IS NULL
ORDER BY f.file;

-- ── 6. Enum + ràng buộc để đối chiếu ─────────────────────────────────────────────
SELECT enum_range(NULL::"FinRevenueType")::text AS fin_revenue_type,
       to_regtype('"FinPaymentMethod"') IS NOT NULL AS co_fin_payment_method;

SELECT conname, pg_get_constraintdef(oid) AS dinh_nghia
FROM pg_constraint
WHERE conname IN ('process_template_step_pic_role_check')
ORDER BY conname;

ROLLBACK;
