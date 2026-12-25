-- Ogs OS — OGS-271: tab "Working link" của khách (link file làm việc: Drive, Sheet, Slides…).
-- Bảng "customer_working_link" + 3 kiểu enum do `prisma db push` tạo từ prisma/schema.prisma (model CustomerWorkingLink) — chạy TRƯỚC file
-- này. File này chỉ bổ sung phần db push không làm:
--   1. Tạo lại kiểu enum / bảng / index nếu vì lý do nào đó chưa có (IF NOT EXISTS, đúng tên Prisma đặt — bình thường là không làm gì).
--   2. Ràng buộc CHECK: tên không rỗng, URL bắt đầu bằng http:// hoặc https://, có ít nhất 1 Type.
-- Chỉ thêm bảng mới, không sửa / xoá dữ liệu cũ. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (nếu cần, chạy tay): DROP TABLE IF EXISTS "customer_working_link";
--   DROP TYPE IF EXISTS "CustomerWorkingLinkType"; DROP TYPE IF EXISTS "CustomerWorkingLinkSource"; DROP TYPE IF EXISTS "CustomerWorkingLinkStatus";

-- ── 1. Kiểu enum / bảng / index (db push đã tạo thì bỏ qua) ──────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CustomerWorkingLinkType') THEN
    CREATE TYPE "CustomerWorkingLinkType" AS ENUM ('SALES_PLAN_PL', 'CONTRACT', 'QUOTATION', 'MARKET_RESEARCH', 'BRIEF', 'REPORT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CustomerWorkingLinkSource') THEN
    CREATE TYPE "CustomerWorkingLinkSource" AS ENUM ('INTERNAL', 'EXTERNAL_OGS_PMAX', 'EXTERNAL_OGS_PMAX_CLIENT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CustomerWorkingLinkStatus') THEN
    CREATE TYPE "CustomerWorkingLinkStatus" AS ENUM ('ACTIVE', 'CLOSED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "customer_working_link" (
  "id" VARCHAR(30) NOT NULL,
  "customer_id" VARCHAR(30) NOT NULL,
  "name" VARCHAR(300) NOT NULL,
  "url" VARCHAR(2048) NOT NULL,
  "types" "CustomerWorkingLinkType"[],
  "source" "CustomerWorkingLinkSource" NOT NULL,
  "status" "CustomerWorkingLinkStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_by_id" VARCHAR(30),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "customer_working_link_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "customer_working_link_customer_id_status_idx" ON "customer_working_link"("customer_id", "status");
CREATE INDEX IF NOT EXISTS "customer_working_link_created_by_id_idx" ON "customer_working_link"("created_by_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_working_link_customer_id_fkey') THEN
    ALTER TABLE "customer_working_link" ADD CONSTRAINT "customer_working_link_customer_id_fkey"
      FOREIGN KEY ("customer_id") REFERENCES "crm_customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_working_link_created_by_id_fkey') THEN
    ALTER TABLE "customer_working_link" ADD CONSTRAINT "customer_working_link_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 2. Ràng buộc dữ liệu (bảng mới, chưa có dòng nào vi phạm) ──────────────
ALTER TABLE "customer_working_link" DROP CONSTRAINT IF EXISTS "customer_working_link_name_check";
ALTER TABLE "customer_working_link" ADD CONSTRAINT "customer_working_link_name_check" CHECK (btrim("name") <> '');
ALTER TABLE "customer_working_link" DROP CONSTRAINT IF EXISTS "customer_working_link_url_check";
ALTER TABLE "customer_working_link" ADD CONSTRAINT "customer_working_link_url_check" CHECK ("url" ~* '^https?://.+');
ALTER TABLE "customer_working_link" DROP CONSTRAINT IF EXISTS "customer_working_link_types_check";
ALTER TABLE "customer_working_link" ADD CONSTRAINT "customer_working_link_types_check" CHECK (coalesce(cardinality("types"), 0) >= 1);
