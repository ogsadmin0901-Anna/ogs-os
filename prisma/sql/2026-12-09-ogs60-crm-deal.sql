-- Ogs OS — OGS-60 (CRM-04): tab Deal trong hồ sơ khách — trường deal, mã DEAL###, Deal Status theo 8 Pipeline Stage,
-- bàn giao dự án (NMV target / ngân sách / kỳ đo).
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-09-ogs60-crm-deal.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (cột / bảng / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên Prisma đặt).
-- Chạy lại nhiều lần vẫn an toàn: chỉ thêm stage còn thiếu, chỉ chuyển deal còn ở stage cũ, chỉ cấp mã cho deal chưa có mã.
-- Bảng crm_code_counter dùng chung với OGS-57 (key "CUS") — ở đây key "DEAL".
-- Danh sách stage: cùng src/lib/crm/deal-model.ts (DEAL_PIPELINE_STAGES).

-- ── 1. Kiểu + cột mới ────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "DealChannel" AS ENUM ('DIRECT', 'PMAX');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "dealCode" VARCHAR(20);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "serviceCategoryId" VARCHAR(30);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "channel" "DealChannel";
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "expectedCloseDate" DATE;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "followUpDate" DATE;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "nextAction" VARCHAR(500);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "quoteUrl" VARCHAR(2000);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "quoteVersion" VARCHAR(50);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "lossReason" VARCHAR(1000);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "nmvTarget" DOUBLE PRECISION;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "approvedBudget" DOUBLE PRECISION;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "measureFrom" DATE;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "measureTo" DATE;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "stageChangedAt" TIMESTAMPTZ;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "handoverProjectId" VARCHAR(30);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "handoverAt" TIMESTAMPTZ;

ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "nmvTarget" DOUBLE PRECISION;
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "approvedBudget" DOUBLE PRECISION;
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "budgetCurrency" VARCHAR(10);
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "measureFrom" DATE;
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "measureTo" DATE;

-- ── 2. Danh mục Service Category + bộ đếm mã ─────────────────────────────────
CREATE TABLE IF NOT EXISTS "crm_service_category" (
    "id" VARCHAR(30) NOT NULL,
    "spaceId" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_service_category_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "crm_code_counter" (
    "spaceId" VARCHAR(30) NOT NULL,
    "key" VARCHAR(20) NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_code_counter_pkey" PRIMARY KEY ("spaceId", "key")
);

CREATE UNIQUE INDEX IF NOT EXISTS "crm_service_category_spaceId_name_key" ON "crm_service_category"("spaceId", "name");
CREATE INDEX IF NOT EXISTS "crm_service_category_spaceId_order_idx" ON "crm_service_category"("spaceId", "order");
CREATE INDEX IF NOT EXISTS "work_item_serviceCategoryId_idx" ON "work_item"("serviceCategoryId");
CREATE UNIQUE INDEX IF NOT EXISTS "work_item_handoverProjectId_key" ON "work_item"("handoverProjectId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_service_category_spaceId_fkey') THEN
    ALTER TABLE "crm_service_category" ADD CONSTRAINT "crm_service_category_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_code_counter_spaceId_fkey') THEN
    ALTER TABLE "crm_code_counter" ADD CONSTRAINT "crm_code_counter_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_serviceCategoryId_fkey') THEN
    ALTER TABLE "work_item" ADD CONSTRAINT "work_item_serviceCategoryId_fkey" FOREIGN KEY ("serviceCategoryId") REFERENCES "crm_service_category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_handoverProjectId_fkey') THEN
    ALTER TABLE "work_item" ADD CONSTRAINT "work_item_handoverProjectId_fkey" FOREIGN KEY ("handoverProjectId") REFERENCES "space_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 3. Pipeline Stage cố định cho mọi space CRM ──────────────────────────────
-- Tên so như stageKey(): thường, gộp khoảng trắng, bỏ khoảng trắng quanh "/".
CREATE TEMP TABLE IF NOT EXISTS "ogs60_stage" ("name" TEXT, "k" TEXT, "ord" INT, "color" TEXT, "phase" TEXT, "status" TEXT);
TRUNCATE "ogs60_stage";
INSERT INTO "ogs60_stage" ("name", "k", "ord", "color", "phase", "status") VALUES
  ('Pitching',         'pitching',         0, '#94a3b8', 'LEAD',      'OPEN'),
  ('Dealing contract', 'dealing contract', 1, '#3b82f6', 'QUALIFIED', 'OPEN'),
  ('Pending',          'pending',          2, '#f59e0b', 'QUALIFIED', 'OPEN'),
  ('Sign off',         'sign off',         3, '#8b5cf6', 'WON',       'WON'),
  ('Active',           'active',           4, '#22c55e', 'WON',       'WON'),
  ('Inactive/ Closed', 'inactive/closed',  5, '#64748b', 'WON',       'WON'),
  ('Cancel',           'cancel',           6, '#ef4444', 'LOST',      'LOST');

CREATE OR REPLACE FUNCTION pg_temp.ogs60_key(n TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $f$
  SELECT lower(regexp_replace(regexp_replace(btrim(n), '\s*/\s*', '/', 'g'), '\s+', ' ', 'g'))
$f$;

-- 3a. Thêm stage còn thiếu.
INSERT INTO "crm_pipeline_stage" ("id", "name", "order", "color", "phase", "spaceId")
SELECT substr(md5(random()::text || s."id" || v."name"), 1, 25), v."name", v."ord", v."color", v."phase"::"CrmStagePhase", s."id"
FROM "space" s
CROSS JOIN "ogs60_stage" v
WHERE s."type" = 'CRM'
  AND NOT EXISTS (SELECT 1 FROM "crm_pipeline_stage" x WHERE x."spaceId" = s."id" AND pg_temp.ogs60_key(x."name") = v."k");

-- 3b. Stage cố định đã có: đúng phase (nhóm Deal Status) + đúng thứ tự cột.
UPDATE "crm_pipeline_stage" x
SET "phase" = v."phase"::"CrmStagePhase", "order" = v."ord"
FROM "ogs60_stage" v, "space" s
WHERE s."id" = x."spaceId" AND s."type" = 'CRM' AND pg_temp.ogs60_key(x."name") = v."k"
  AND (x."phase"::text IS DISTINCT FROM v."phase" OR x."order" IS DISTINCT FROM v."ord");

-- ── 4. Chuyển deal cũ sang stage cố định: đang mở → Pitching, Won → Sign off, Lost → Cancel ──
WITH target AS (
  SELECT DISTINCT ON (x."spaceId", pg_temp.ogs60_key(x."name")) x."spaceId", pg_temp.ogs60_key(x."name") AS k, x."id"
  FROM "crm_pipeline_stage" x
  WHERE pg_temp.ogs60_key(x."name") IN ('pitching', 'sign off', 'cancel')
  ORDER BY x."spaceId", pg_temp.ogs60_key(x."name"), x."order", x."id"
), moved AS (
  SELECT w."id", w."spaceId",
    CASE
      WHEN st."phase" = 'WON' OR (st."id" IS NULL AND w."status" = 'DONE') THEN 'WON'
      WHEN st."phase" = 'LOST' THEN 'LOST'
      ELSE 'OPEN'
    END AS outcome
  FROM "work_item" w
  JOIN "space" s ON s."id" = w."spaceId" AND s."type" = 'CRM'
  LEFT JOIN "crm_pipeline_stage" st ON st."id" = w."stageId"
  LEFT JOIN "work_item_type" t ON t."id" = w."typeId"
  WHERE (st."id" IS NOT NULL AND pg_temp.ogs60_key(st."name") NOT IN (SELECT "k" FROM "ogs60_stage"))
     OR (w."stageId" IS NULL AND t."name" = 'Deal')
)
UPDATE "work_item" w
SET "stageId" = tg."id",
    "lossReason" = CASE WHEN m.outcome = 'LOST' AND COALESCE(btrim(w."lossReason"), '') = '' THEN 'Dữ liệu cũ' ELSE w."lossReason" END,
    "qualifiedAt" = CASE WHEN m.outcome = 'WON' THEN COALESCE(w."qualifiedAt", w."wonAt", w."updatedAt") ELSE w."qualifiedAt" END,
    "wonAt" = CASE WHEN m.outcome = 'WON' THEN COALESCE(w."wonAt", w."updatedAt") ELSE NULL END,
    "lostAt" = CASE WHEN m.outcome = 'LOST' THEN COALESCE(w."lostAt", w."updatedAt") ELSE NULL END,
    "stageChangedAt" = COALESCE(w."stageChangedAt", CASE m.outcome
      WHEN 'WON' THEN COALESCE(w."wonAt", w."updatedAt")
      WHEN 'LOST' THEN COALESCE(w."lostAt", w."updatedAt")
      ELSE w."createdAt" END)
FROM moved m
JOIN target tg ON tg."spaceId" = m."spaceId"
  AND tg.k = CASE m.outcome WHEN 'WON' THEN 'sign off' WHEN 'LOST' THEN 'cancel' ELSE 'pitching' END
WHERE w."id" = m."id";

-- 4b. Deal đã ở stage cố định: Lost thiếu lý do → "Dữ liệu cũ"; Won thiếu mốc Won; thiếu thời điểm đổi stage.
UPDATE "work_item" w
SET "lossReason" = 'Dữ liệu cũ'
FROM "crm_pipeline_stage" x
WHERE x."id" = w."stageId" AND pg_temp.ogs60_key(x."name") = 'cancel' AND COALESCE(btrim(w."lossReason"), '') = '';

UPDATE "work_item" w
SET "wonAt" = COALESCE(w."stageChangedAt", w."updatedAt"), "qualifiedAt" = COALESCE(w."qualifiedAt", w."stageChangedAt", w."updatedAt")
FROM "crm_pipeline_stage" x
WHERE x."id" = w."stageId" AND pg_temp.ogs60_key(x."name") IN ('sign off', 'active', 'inactive/closed') AND w."wonAt" IS NULL;

UPDATE "work_item" w
SET "stageChangedAt" = w."createdAt"
WHERE w."stageId" IS NOT NULL AND w."stageChangedAt" IS NULL;

-- 4c. Bỏ stage cũ không còn deal nào (deal đã chuyển ở bước 4).
DELETE FROM "crm_pipeline_stage" x
USING "space" s
WHERE s."id" = x."spaceId" AND s."type" = 'CRM'
  AND pg_temp.ogs60_key(x."name") NOT IN (SELECT "k" FROM "ogs60_stage")
  AND NOT EXISTS (SELECT 1 FROM "work_item" w WHERE w."stageId" = x."id");

-- ── 5. Mã DEAL### bù cho deal cũ: theo ngày tạo, mỗi space 1 dãy, nối tiếp số đã cấp ──
WITH base AS (
  SELECT s."id" AS "spaceId",
    GREATEST(
      COALESCE((SELECT c."value" FROM "crm_code_counter" c WHERE c."spaceId" = s."id" AND c."key" = 'DEAL'), 0),
      COALESCE((SELECT MAX(CAST(substr(w."dealCode", 5) AS BIGINT))::int FROM "work_item" w
                WHERE w."spaceId" = s."id" AND w."dealCode" ~ '^DEAL[0-9]+$'), 0)
    ) AS n
  FROM "space" s
), numbered AS (
  SELECT w."id", w."spaceId", ROW_NUMBER() OVER (PARTITION BY w."spaceId" ORDER BY w."createdAt", w."id") AS rn
  FROM "work_item" w
  JOIN "work_item_type" t ON t."id" = w."typeId" AND t."name" = 'Deal'
  WHERE w."dealCode" IS NULL AND w."spaceId" IS NOT NULL
)
UPDATE "work_item" w
SET "dealCode" = 'DEAL' || CASE WHEN length((b.n + n.rn)::text) < 3 THEN lpad((b.n + n.rn)::text, 3, '0') ELSE (b.n + n.rn)::text END
FROM numbered n
JOIN base b ON b."spaceId" = n."spaceId"
WHERE w."id" = n."id";

-- Bộ đếm = số DEAL lớn nhất đang có (không lùi bộ đếm đang có).
INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
SELECT w."spaceId", 'DEAL', MAX(CAST(substr(w."dealCode", 5) AS BIGINT))::int, now()
FROM "work_item" w
WHERE w."dealCode" ~ '^DEAL[0-9]+$' AND w."spaceId" IS NOT NULL
GROUP BY w."spaceId"
ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now();

CREATE UNIQUE INDEX IF NOT EXISTS "work_item_spaceId_dealCode_key" ON "work_item"("spaceId", "dealCode");

DROP TABLE IF EXISTS "ogs60_stage";
