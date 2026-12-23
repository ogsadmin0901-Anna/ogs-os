-- Ogs OS — OGS-212: Dự án khách — Đóng (Status HĐ "Đã kết thúc") và Gia hạn (PRJ tiền nhiệm + danh mục dịch vụ của dự án).
-- Cột space_project.predecessor_project_id (khoá duy nhất) và bảng space_project_service do `prisma db push` tạo từ prisma/schema.prisma;
-- ở đây tạo lại bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch. File này thêm:
--   1. CHECK Status HĐ của dự án: thêm "Đã kết thúc" (9 chữ — src/lib/projects/client-project-model.ts PROJECT_CONTRACT_STATUSES).
--   2. Cột PRJ tiền nhiệm + bảng dịch vụ của dự án (nếu db push chưa tạo).
--   3. Dữ liệu cũ: mỗi dự án đang gắn dịch vụ (serviceCategoryId) có sẵn 1 dòng dịch vụ — PIC = PIC dự án, Giá trị để trống.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn: ràng buộc / cột / bảng đã có thì bỏ qua, dòng dịch vụ đã có thì
-- không thêm lại (khoá duy nhất project_id + service_id). Không BEGIN / COMMIT.

-- ── 1. Status HĐ của dự án ─────────────────────────────────────────────────────
ALTER TABLE "space_project" DROP CONSTRAINT IF EXISTS "space_project_contract_status_chk";
ALTER TABLE "space_project" ADD CONSTRAINT "space_project_contract_status_chk" CHECK (
  "contract_status" IS NULL OR "contract_status" IN (
    'Đang review HD', 'Chờ ký', 'Đã ký', 'Đang thực hiện', 'Tạm dừng', 'Hoàn thành', 'Đã thanh lý', 'Hủy', 'Đã kết thúc'
  )
);

-- ── 2. PRJ tiền nhiệm + bảng dịch vụ của dự án ─────────────────────────────────
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "predecessor_project_id" VARCHAR(30);
CREATE UNIQUE INDEX IF NOT EXISTS "space_project_predecessor_project_id_key" ON "space_project"("predecessor_project_id");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'space_project_predecessor_project_id_fkey') THEN
    ALTER TABLE "space_project" ADD CONSTRAINT "space_project_predecessor_project_id_fkey"
      FOREIGN KEY ("predecessor_project_id") REFERENCES "space_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
-- Không tự nối chính mình.
DO $$ BEGIN
  ALTER TABLE "space_project" ADD CONSTRAINT "space_project_predecessor_not_self_chk" CHECK ("predecessor_project_id" IS NULL OR "predecessor_project_id" <> "id");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "space_project_service" (
    "id" VARCHAR(30) NOT NULL,
    "project_id" VARCHAR(30) NOT NULL,
    "service_id" VARCHAR(30) NOT NULL,
    "pic_user_id" VARCHAR(30),
    "value" DECIMAL(18,0),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "space_project_service_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "space_project_service_project_id_service_id_key" ON "space_project_service"("project_id", "service_id");
CREATE INDEX IF NOT EXISTS "space_project_service_service_id_idx" ON "space_project_service"("service_id");
CREATE INDEX IF NOT EXISTS "space_project_service_pic_user_id_idx" ON "space_project_service"("pic_user_id");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'space_project_service_project_id_fkey') THEN
    ALTER TABLE "space_project_service" ADD CONSTRAINT "space_project_service_project_id_fkey"
      FOREIGN KEY ("project_id") REFERENCES "space_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'space_project_service_service_id_fkey') THEN
    ALTER TABLE "space_project_service" ADD CONSTRAINT "space_project_service_service_id_fkey"
      FOREIGN KEY ("service_id") REFERENCES "crm_service_category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'space_project_service_pic_user_id_fkey') THEN
    ALTER TABLE "space_project_service" ADD CONSTRAINT "space_project_service_pic_user_id_fkey"
      FOREIGN KEY ("pic_user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
-- Giá trị không âm (như số tiền hợp đồng).
DO $$ BEGIN
  ALTER TABLE "space_project_service" ADD CONSTRAINT "space_project_service_value_chk" CHECK ("value" IS NULL OR "value" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 3. Dữ liệu cũ: 1 dòng dịch vụ theo dịch vụ đang gắn ─────────────────────────
INSERT INTO "space_project_service" ("id", "project_id", "service_id", "pic_user_id", "value", "created_at")
SELECT
  'sps' || substr(md5(random()::text || p."id" || clock_timestamp()::text), 1, 22),
  p."id",
  p."serviceCategoryId",
  p."ownerId",
  NULL,
  CURRENT_TIMESTAMP
FROM "space_project" p
WHERE p."serviceCategoryId" IS NOT NULL
ON CONFLICT ("project_id", "service_id") DO NOTHING;
