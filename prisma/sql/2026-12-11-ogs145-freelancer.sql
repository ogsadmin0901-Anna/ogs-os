-- Ogs OS — OGS-145: danh bạ Freelancer bên ngoài (không tài khoản) + cột work_item.freelancer_ids (Người phối hợp là freelancer).
-- Phát hành tự chạy file này 1 lần SAU `prisma db push`. db push đã tạo bảng / cột từ prisma/schema.prisma (Freelancer,
-- WorkItem.freelancerIds) → các lệnh tạo dưới đây chỉ là lưới an toàn: IF NOT EXISTS, đúng tên Prisma đặt (db push sau đó không thấy lệch).
-- Thêm CHECK: tên không rỗng sau khi cắt khoảng trắng (server cũng kiểm — src/lib/freelancers/freelancer-model.ts).
-- Chạy lại nhiều lần vẫn an toàn. KHÔNG sửa dữ liệu cũ: việc cũ nhận freelancer_ids = '{}' (mặc định), collaborator_ids giữ nguyên.

CREATE TABLE IF NOT EXISTS "freelancer" (
    "id" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(30),
    "email" VARCHAR(200),
    "note" VARCHAR(500),
    "createdById" VARCHAR(30),
    "archivedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "freelancer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "freelancer_createdById_idx" ON "freelancer"("createdById");

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "freelancer_ids" VARCHAR(30)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(30)[];

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'freelancer_createdById_fkey') THEN
    ALTER TABLE "freelancer" ADD CONSTRAINT "freelancer_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'freelancer_name_not_blank') THEN
    ALTER TABLE "freelancer" ADD CONSTRAINT "freelancer_name_not_blank" CHECK (length(btrim("name")) > 0);
  END IF;
END $$;
