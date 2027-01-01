-- Ogs OS — OGS-432: Nhập khoản chi từ sheet 04 FO (tab Chi phí & Thanh toán).
-- Đúng model FinExpense ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau
-- db push đều không lệch). CHỈ THÊM 8 cột vào bảng khoản chi fin_expense + 2 index + 1 khoá ngoại tới dự án. Cột mới rỗng được (hoặc mặc
-- định false) → khoản chi đang có để trống, số Phải trả / P&L của chúng không đổi. Không sửa / xoá dòng nào đang có. Chạy lại an toàn.
-- Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): ALTER TABLE "fin_expense" DROP COLUMN IF EXISTS "account_override", DROP COLUMN IF EXISTS "exclude_from_pnl",
-- DROP COLUMN IF EXISTS "pit_withheld", DROP COLUMN IF EXISTS "fx_fee_pct", DROP COLUMN IF EXISTS "fx_fee_amount", DROP COLUMN IF EXISTS
-- "project_id", DROP COLUMN IF EXISTS "fo_approval_status", DROP COLUMN IF EXISTS "data_source"; — và bỏ các trường tương ứng trong
-- prisma/schema.prisma.

-- ── 1. Cột mới (rỗng được) ─────────────────────────────────────────────────────
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "account_override" VARCHAR(20);
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "exclude_from_pnl" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "pit_withheld" DECIMAL(18, 0);
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "fx_fee_pct" DECIMAL(7, 4);
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "fx_fee_amount" DECIMAL(18, 0);
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "project_id" VARCHAR(30);
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "fo_approval_status" VARCHAR(20);
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "data_source" VARCHAR(30);

-- ── 2. Index ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS "fin_expense_project_id_idx" ON "fin_expense"("project_id");
CREATE INDEX IF NOT EXISTS "fin_expense_fo_approval_status_idx" ON "fin_expense"("fo_approval_status");

-- ── 3. Khoá ngoại tới dự án (xoá dự án → khoản chi bỏ trống Project_ID) ─────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_expense_project_id_fkey') THEN
    ALTER TABLE "fin_expense" ADD CONSTRAINT "fin_expense_project_id_fkey"
      FOREIGN KEY ("project_id") REFERENCES "space_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
