-- Ogs OS — OGS-35 Phần B (PRJ-01): mã dự án PRJ### theo space, cờ dự án nội bộ, dịch vụ / kênh, mục tiêu / KPI.
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-09-ogs35-project-code.sql --schema prisma/schema.prisma
-- Cần chạy SAU file OGS-57 / OGS-60 (bảng crm_code_counter, crm_service_category, kiểu "DealChannel").
-- Chạy trước hoặc sau `prisma db push` đều được (cột / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên Prisma đặt).
-- Chạy lại nhiều lần vẫn an toàn: chỉ cấp mã cho dự án chưa có mã, bộ đếm chỉ tăng.
-- Định dạng mã: "PRJ" + số đệm 3 chữ số; ≥ 1000 thì dài thêm (giống formatProjectCode ở src/lib/projects/project-code-model.ts).

-- ── 1. Cột mới ───────────────────────────────────────────────────────────────
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "projectCode" VARCHAR(20);
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "isInternal" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "serviceCategoryId" VARCHAR(30);
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "channel" "DealChannel";
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "goalKpi" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "space_project_spaceId_projectCode_key" ON "space_project"("spaceId", "projectCode");
CREATE INDEX IF NOT EXISTS "space_project_serviceCategoryId_idx" ON "space_project"("serviceCategoryId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'space_project_serviceCategoryId_fkey') THEN
    ALTER TABLE "space_project" ADD CONSTRAINT "space_project_serviceCategoryId_fkey"
      FOREIGN KEY ("serviceCategoryId") REFERENCES "crm_service_category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 2. Đánh số bù dự án cũ theo ngày tạo, nối tiếp số PRJ lớn nhất đang có của space ─────
WITH "maxed" AS (
  SELECT "spaceId", COALESCE(MAX(CAST(substr("projectCode", 4) AS BIGINT)), 0) AS "mx"
  FROM "space_project" WHERE "projectCode" ~ '^PRJ[0-9]+$' GROUP BY "spaceId"
), "numbered" AS (
  SELECT p."id",
         COALESCE(m."mx", 0) + ROW_NUMBER() OVER (PARTITION BY p."spaceId" ORDER BY p."createdAt", p."id") AS "n"
  FROM "space_project" p
  LEFT JOIN "maxed" m ON m."spaceId" = p."spaceId"
  WHERE p."projectCode" IS NULL
)
UPDATE "space_project" p
SET "projectCode" = 'PRJ' || CASE WHEN n."n" < 1000 THEN lpad(n."n"::text, 3, '0') ELSE n."n"::text END
FROM "numbered" n
WHERE p."id" = n."id";

-- ── 3. Bộ đếm (space, "PRJ") ≥ số lớn nhất đang có — chỉ tăng ─────────────────
INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
SELECT "spaceId", 'PRJ', MAX(CAST(substr("projectCode", 4) AS BIGINT))::int, now()
FROM "space_project" WHERE "projectCode" ~ '^PRJ[0-9]+$' GROUP BY "spaceId"
ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now();
