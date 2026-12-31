-- Ogs OS — OGS-419: People · tab Nhân viên — Nghỉ việc + checklist offboarding.
-- Đúng model ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều
-- không lệch). CHỈ THÊM: 2 cột rỗng được trên hr_employee (ngày nghỉ việc, lý do nghỉ — hồ sơ cũ để trống) + 1 bảng mới
-- hr_employee_offboarding_item (bảng rỗng; dòng chỉ sinh khi HR bấm "Nghỉ việc"). Không sửa / xoá dòng nào đang có. Chạy lại an toàn.
-- Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): DROP TABLE IF EXISTS "hr_employee_offboarding_item"; ALTER TABLE "hr_employee" DROP COLUMN IF EXISTS
-- "resignedAt", DROP COLUMN IF EXISTS "resignReason"; — và bỏ các trường / model tương ứng trong prisma/schema.prisma.

-- ── 1. Cột mới trên hr_employee (rỗng được) ───────────────────────────────────
ALTER TABLE "hr_employee" ADD COLUMN IF NOT EXISTS "resignedAt" DATE;
ALTER TABLE "hr_employee" ADD COLUMN IF NOT EXISTS "resignReason" VARCHAR(500);

-- ── 2. Checklist nghỉ việc: 1 dòng / nhân viên / mục ──────────────────────────
CREATE TABLE IF NOT EXISTS "hr_employee_offboarding_item" (
    "id" VARCHAR(30) NOT NULL,
    "employeeId" VARCHAR(30) NOT NULL,
    "itemCode" VARCHAR(40) NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneByUserId" VARCHAR(30),
    "doneAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hr_employee_offboarding_item_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "hr_employee_offboarding_item_employeeId_itemCode_key"
  ON "hr_employee_offboarding_item"("employeeId", "itemCode");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_employee_offboarding_item_employeeId_fkey') THEN
    ALTER TABLE "hr_employee_offboarding_item" ADD CONSTRAINT "hr_employee_offboarding_item_employeeId_fkey"
      FOREIGN KEY ("employeeId") REFERENCES "hr_employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hr_employee_offboarding_item_doneByUserId_fkey') THEN
    ALTER TABLE "hr_employee_offboarding_item" ADD CONSTRAINT "hr_employee_offboarding_item_doneByUserId_fkey"
      FOREIGN KEY ("doneByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
