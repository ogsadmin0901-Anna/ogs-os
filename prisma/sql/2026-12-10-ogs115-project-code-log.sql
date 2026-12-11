-- Ogs OS — OGS-115: bảng nhật ký đổi mã dự án (ai đổi, mã cũ → mã mới, lúc nào). Ghi ở src/lib/projects/project-code-change-db.ts.
-- Phát hành tự chạy file này 1 lần sau `prisma db push` (db push thường đã tạo bảng — mọi lệnh dưới dùng IF NOT EXISTS nên chạy lại an toàn).
-- Chạy tay trước khi lên bản (staging rồi production) cũng được:
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs115-project-code-log.sql --schema prisma/schema.prisma
-- Tên khoá / index đúng tên Prisma đặt cho model SpaceProjectCodeLog. changedById không khoá ngoại (nhật ký giữ nguyên khi xoá tài khoản).

CREATE TABLE IF NOT EXISTS "space_project_code_log" (
  "id"          VARCHAR(30) NOT NULL,
  "projectId"   VARCHAR(30) NOT NULL,
  "oldCode"     VARCHAR(20) NOT NULL,
  "newCode"     VARCHAR(20) NOT NULL,
  "changedById" VARCHAR(30) NOT NULL,
  "createdAt"   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "space_project_code_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "space_project_code_log_projectId_createdAt_idx" ON "space_project_code_log"("projectId", "createdAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'space_project_code_log_projectId_fkey') THEN
    ALTER TABLE "space_project_code_log" ADD CONSTRAINT "space_project_code_log_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "space_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
