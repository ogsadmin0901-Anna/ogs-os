-- Ogs OS — OGS-422: People · tab 6 Lương & phúc lợi — thưởng / commission + người duyệt trên dòng lương, bảng chính sách, bảng tỷ lệ BH.
-- Đúng model ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều
-- không lệch). CHỈ THÊM, không sửa / xoá dòng nào đang có, KHÔNG gieo số nào:
--   1. hr_employee_salary: 3 cột mới, rỗng được (bonusAmount, bonusNote, approvedById) — dòng lương cũ để trống cả 3.
--   2. hr_salary_policy: bảng mới (chính sách lương tháng 13 / phúc lợi / incentive) — rỗng.
--   3. hr_insurance_rate: bảng mới (tỷ lệ BHXH / BHYT / BHTN) — rỗng; người có quyền lương nhập sau khi FIN xác nhận.
-- 2 bảng mới chỉ được THÊM bản (trigger chặn UPDATE như dòng lương). Trigger chặn sửa dòng lương nằm ở prisma/sql/bootstrap.sql (đã thêm
-- 2 cột thưởng vào danh sách cột bị chặn). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): DROP TABLE IF EXISTS "hr_insurance_rate", "hr_salary_policy"; ALTER TABLE "hr_employee_salary"
-- DROP COLUMN IF EXISTS "bonusAmount", DROP COLUMN IF EXISTS "bonusNote", DROP COLUMN IF EXISTS "approvedById"; — và bỏ các model / trường
-- tương ứng trong prisma/schema.prisma + 2 cột thưởng trong trigger ở bootstrap.sql.

-- ── 1. Thưởng / commission + người duyệt trên dòng lương ──────────────────────
ALTER TABLE "hr_employee_salary" ADD COLUMN IF NOT EXISTS "bonusAmount" BIGINT;
ALTER TABLE "hr_employee_salary" ADD COLUMN IF NOT EXISTS "bonusNote" VARCHAR(200);
ALTER TABLE "hr_employee_salary" ADD COLUMN IF NOT EXISTS "approvedById" VARCHAR(30);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_employee_salary_approvedById_fkey') THEN
    ALTER TABLE "hr_employee_salary" ADD CONSTRAINT "hr_employee_salary_approvedById_fkey"
      FOREIGN KEY ("approvedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "hr_employee_salary" DROP CONSTRAINT IF EXISTS "hr_employee_salary_bonus_amount_check";
ALTER TABLE "hr_employee_salary" ADD CONSTRAINT "hr_employee_salary_bonus_amount_check"
  CHECK ("bonusAmount" IS NULL OR "bonusAmount" >= 0);

-- ── 2. Chính sách lương tháng 13 / phúc lợi / incentive ───────────────────────
CREATE TABLE IF NOT EXISTS "hr_salary_policy" (
    "id" VARCHAR(30) NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "content" TEXT NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "createdById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_salary_policy_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "hr_salary_policy_type_effectiveDate_idx" ON "hr_salary_policy"("type", "effectiveDate");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_salary_policy_createdById_fkey') THEN
    ALTER TABLE "hr_salary_policy" ADD CONSTRAINT "hr_salary_policy_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "hr_salary_policy" DROP CONSTRAINT IF EXISTS "hr_salary_policy_type_check";
ALTER TABLE "hr_salary_policy" ADD CONSTRAINT "hr_salary_policy_type_check"
  CHECK ("type" IN ('THIRTEENTH_MONTH', 'BENEFIT', 'INCENTIVE'));

-- ── 3. Tỷ lệ đóng bảo hiểm (%) ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "hr_insurance_rate" (
    "id" VARCHAR(30) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "employeeRate" DECIMAL(5,2) NOT NULL,
    "employerRate" DECIMAL(5,2) NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "createdById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_insurance_rate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "hr_insurance_rate_kind_effectiveDate_idx" ON "hr_insurance_rate"("kind", "effectiveDate");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_insurance_rate_createdById_fkey') THEN
    ALTER TABLE "hr_insurance_rate" ADD CONSTRAINT "hr_insurance_rate_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "hr_insurance_rate" DROP CONSTRAINT IF EXISTS "hr_insurance_rate_kind_check";
ALTER TABLE "hr_insurance_rate" ADD CONSTRAINT "hr_insurance_rate_kind_check" CHECK ("kind" IN ('BHXH', 'BHYT', 'BHTN'));
ALTER TABLE "hr_insurance_rate" DROP CONSTRAINT IF EXISTS "hr_insurance_rate_rates_check";
ALTER TABLE "hr_insurance_rate" ADD CONSTRAINT "hr_insurance_rate_rates_check"
  CHECK ("employeeRate" BETWEEN 0 AND 100 AND "employerRate" BETWEEN 0 AND 100);

-- ── 4. Hai bảng mới chỉ THÊM bản, không sửa (như dòng lương OGS-68) ──────────
-- Chỉ bắt cột nội dung — "createdById" vẫn được SetNull khi xoá User.
CREATE OR REPLACE FUNCTION "hr_salary_version_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '%: chỉ được thêm bản mới, không được sửa bản cũ (OGS-422)', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "hr_salary_policy_append_only" ON "hr_salary_policy";
CREATE TRIGGER "hr_salary_policy_append_only"
  BEFORE UPDATE OF "type", "content", "effectiveDate", "createdAt"
  ON "hr_salary_policy"
  FOR EACH ROW EXECUTE FUNCTION "hr_salary_version_append_only"();

DROP TRIGGER IF EXISTS "hr_insurance_rate_append_only" ON "hr_insurance_rate";
CREATE TRIGGER "hr_insurance_rate_append_only"
  BEFORE UPDATE OF "kind", "employeeRate", "employerRate", "effectiveDate", "createdAt"
  ON "hr_insurance_rate"
  FOR EACH ROW EXECUTE FUNCTION "hr_salary_version_append_only"();
