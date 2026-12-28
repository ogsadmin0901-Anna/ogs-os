-- Ogs OS — OGS-338 (CEO Command Center · Tab 1 Mục tiêu kinh doanh): cột "Nhóm CEO" cho Sub-category chi của Finance.
-- fin_expense_sub_category.ceo_group = 'SALARY' (Lương) | 'INSURANCE' (Bảo hiểm) | NULL (Không — mặc định). Chỉ có nghĩa với Sub-category
-- thuộc Category Payroll (fincat_payroll); máy chủ chặn gán cho Category khác. Khối D (P&L Summary) đọc Actual Lương / Bảo hiểm theo cột này.
-- `prisma db push` cũng tạo cột (model FinExpenseSubCategory.ceoGroup); ở đây thêm bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay
-- sau db push đều không lệch. Không sửa dòng cũ (mọi Sub-category đang có giữ NULL = "Không").
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (IF NOT EXISTS, ràng buộc đã có thì bỏ qua). Không BEGIN / COMMIT.

ALTER TABLE "fin_expense_sub_category" ADD COLUMN IF NOT EXISTS "ceo_group" VARCHAR(20);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_expense_sub_category_ceo_group_chk') THEN
    ALTER TABLE "fin_expense_sub_category" ADD CONSTRAINT "fin_expense_sub_category_ceo_group_chk"
      CHECK ("ceo_group" IS NULL OR "ceo_group" IN ('SALARY', 'INSURANCE'));
  END IF;
END $$;
